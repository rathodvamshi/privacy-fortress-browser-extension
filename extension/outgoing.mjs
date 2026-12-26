import {project} from './variants.mjs'
import {ownerView} from './references.mjs'

// A separate pass over what will leave the editor. No scan() dependency.
const signals=[
 [/\b[\w.%+-]+@[\w.-]+\.[a-z]{2,}\b/i,'an email address'],
 [/\b[A-Z]{5}\d{4}[A-Z]\b/i,'a PAN-like identifier'],
 [/(?:^|[^\d])(?:\d[ \t-]?){12,19}(?!\d)/,'a long number'],
 [/\b(?:account|a\/c|mobile|phone|whatsapp|aadhaar|card)(?:\s+(?:number|no\.?|is|was)){0,3}[\s:=+()-]*(?:\d[\s()-]*){8,}/i,'a contact or account number'],
 [/\b(?:otp|cvv|pin|passcode)\s*(?:is|:|=)?\s*\d{3,8}\b/i,'an access code'],
 [/\[PERSON_\d+\][ \t]+(?!(?:I|My|The|And|Please|Can|From|In|To|At|Is|For|Was|Who|What|Dr|Sir|Ji|Today|Yesterday)\b)\p{Lu}[\p{L}\p{M}-]+(?=[,.!?;]|$)/u,'a possible surname after a masked name']
]
const intent=/\b(?:how|why|what|where|when|suggest|recommend|compare|write|draft|calculate|convert|translate|explain|find|summarize|never|without|not|avoid|only|except|don't|do not)\b|(?:बताओ|नहीं|चाहिए|వద్దు|చెప్పు)/giu
export function inspect(text,rows,p){
 const output=project(p.output).text.normalize('NFKC')
 for(const [pattern,kind] of signals)if(pattern.test(output))p.issues.push('Outgoing check found '+kind+'. Select the remaining text and mask it.')
 if(/\b(?:only|sole|first|youngest|oldest|one of (?:two|three|\d+))\b.{0,60}\b(?:at|in|on|from|of)\b/i.test(output))
  p.warnings.push('A unique role or group can identify someone. Remove the specific organization or role.')
 const clues=[/\b\d{1,3}\s*(?:years? old|yo|yrs?)\b|\bi['’]m\s+\d{1,3}\b/i,/\b(?:female|male|married|widowed|divorced)\b/i,/\b(?:engineer|teacher|doctor|manager|developer|student|designer|nurse|professor|work at|employed by)\b/i,/\b(?:diagnosed|pain|diabetes|blood sugar|salary|earning|balance)\b/i,/\b(?:live|living|based|work|study)\s+(?:in|at)\s+\p{L}/iu]
 if(clues.filter(x=>x.test(output)).length>=3)p.warnings.push('Several visible personal clues could identify someone together. Review age, role, location and sensitive context.')
 if((text.match(intent)||[]).length>(p.output.match(intent)||[]).length)
  p.warnings.push('A request or constraint may be hidden. Check the protected wording before sharing.')
 if(rows.some(r=>r.action==='mask'&&['CITY','AREA','ADDRESS','IFSC'].includes(r.type))&&/\b(?:near me|nearby|route|weather|branch|distance)\b/i.test(text))
  p.warnings.push('A location or branch lookup may need more context. Check whether the visible information is sufficient.')
 for(const r of rows){
  const unclear=ownerView(r)?.unclear||r.unresolved
  const score=r.boundaryScore??r.score
  r.certainty=unclear?'Check owner':score!=null?'Model score '+(score<.8?'low':score<.95?'medium':'high'):r.manual?'Selected':r.review?'Check match':'Rule match'
  if(score!=null&&score<.8)p.warnings.push('Low model score. Check the highlighted boundaries.')
 }
}
