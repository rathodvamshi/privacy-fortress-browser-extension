// Original UTF-16 offsets come from capture positions, including after emoji.
const platform=String.raw`(?:insta(?:gram)?|ig|snap(?:chat)?|fb|facebook|telegram|twitter|tiktok|linkedin|reddit|discord|github|youtube|whatsapp|x)`
const account=String.raw`(?:acc(?:ount|t)?|profile|page|channel)`
const field=String.raw`(?:user[\s_-]*name|handle|screen name|user[\s_-]*id|login id)`
const suffix='(?:'+field+'|name|nm|id)'
const social='(?:'+platform+'(?:\\s+'+account+')?(?:\\s+'+suffix+')?|'+account+'\\s+'+suffix+'|'+field+')'
const link=String.raw`(?:was changed to|is changed to|was updated to|used to be|was previously|was formerly|is now|has been|was|is|were|called|named|goes by|as|hai)`
const sep=String.raw`(?:\s+(?:LINK\b\s*)?(?:[:=–-]\s*)?|\s*[:=–]\s*)["'“‘]*`.replace('LINK',link)
const username=String.raw`@?[\p{L}\p{M}\p{N}_](?:[\p{L}\p{M}\p{N}_.-]*[\p{L}\p{M}\p{N}_])?`
const role=String.raw`(?:friend|freind|frnd|frd|brother|sister|manager|dost|bro|sis|father|mother|dad|mom|teacher|colleague|cousin|classmate|boss)`
const word=String.raw`[\p{L}\p{M}]+(?:['’\-][\p{L}\p{M}]+)*`
const person=String.raw`(?:\p{L}(?:[ .]+\p{L}){2,}(?!\p{L})|WORD)`.replace('WORD',word)
const status=/^(?:how|why|what|can|do|i|is|was|were|are|has|have|been|used|called|as|account|acc|profile|id|username|name|password|login|bio|settings|email|support|app|number|my|me|a|an|the|your|his|her|their|not|no|never|very|suddenly|recently|already|still|temporarily|permanently|now|just|got|hacked|blocked|disabled|locked|deleted|banned|lost|suspended|recovered|reported|restricted|private|public|stolen|compromised|deactivated|closed|created|active|inactive|verified|unavailable|missing|removed|changed|working|down|inaccessible|on|in|to|from|for|of|and|or|but|with|hai|at|unknown|available|taken|forgotten|reset|help|please|ideas|suggestions|generator|change|error|issue|recovery|code|link|followers|posts|back|page|new|old)$/iu
const filler=/^(?:uncle|aunt|wife|husband|daughter|son|लोग|है|family|listed|printed|shown|written|recorded|goes|went|go|makes|making|doing|writing|developing|building|applying|creating|reading|running|facing|getting|visiting|traveling|travelling|sending|talking|tomorrow|later|private|confidential|hidden|anonymous|unknown|who|whom|whose|which|that|there|here|where|really|very|currently|just|now|also|still|always|feeling|interested|trying|experiencing|confused|ready|sure|fine|sick|tired|upset|busy|excited|available|unavailable|learning|building|preparing|leaving|waiting|developing|having|asking|unable|a|an|the|my|me|your|his|her|their|he|she|they|it|we|i|name|nm|naam|peru|is|was|were|been|are|am|and|or|using|trying|going|looking|living|lives|stays|works|working|studying|writing|from|in|on|at|to|not|only|called|used|meaning|of|for|please|change|ideas|should|can|do|what|how|help|very|now|happy|sad|sorry|having|unable|planning|here|account|user|profile|insta|instagram|bank|city|school|college|file|company|project|id|password|first|last|full|real|old|new|display|middle|another)$/iu
const roleOnly=new RegExp('^'+role+'$','i')
const rx=s=>new RegExp(s.replaceAll('SOCIAL',social).replaceAll('ROLE',role).replaceAll('PERSON',person).replaceAll('WORD',word).replaceAll('SEP',sep).replaceAll('USER',username).replaceAll('ACC',account).replaceAll('LINK',link),'dgiu')
const forward=rx(String.raw`\b(SOCIAL)\bSEP(USER)`)
const reverse=rx(String.raw`(?<![\p{L}\p{N}_@])(USER)\s+(?:is|was|used to be)\s+(?:my|his|her|their|our)\s+SOCIAL\b`)
const bare=rx(String.raw`\b(?:my|his|her|their|our)\s+ACC\s+LINKSEP(USER)`)
const explicit=rx(String.raw`(?:\b(?:name|naem|nm|naam|peru)\b|నా పేరు|मेरा नाम|\b(?:i am|i['’]m|myself|call me|i was called|i go by)\b)SEP(PERSON)`)
const relative=rx(String.raw`\b(?:my|his|her|their|mera|naa?)\s+(ROLE)(?:['’]s)?\b(?:\s+(?:name|nm|naam|peru)\b)?SEP(PERSON)`)
const inverted=rx(String.raw`(?<!\p{L})(WORD)\s+(?:(?:is|was) my (?:name|ROLE)|lives in|owes\b|borrowed\b|stays in|here\b)`)
const other=rx(String.raw`\b(?:owes|another|met)\s+(WORD)`)
const broken=rx(String.raw`\bmy\s+(WORD)\s+name (?:is|was)\b`)
// Check grammatical context without rewriting any original characters.
export function passiveAction(text,start,end){
 const value=text.slice(start,end)
 if(!/^[a-z]+$/i.test(value))return false
 const left=text.slice(Math.max(0,start-80),start)
 const right=text.slice(end,end+80)
 if(!/\b(?:is|was|were|been|being|got|gets|are)\s+(?:(?:also|originally|previously|currently|now|still|personally|mostly|usually|formerly|once|jointly)\s+)?$/i.test(left))return false
 if(/^(?:looked|taken|cared|set|handed|logged|signed|locked|shut|passed|transferred|given|moved)$/i.test(value)&&/^\s+(?:after|care of|over|for|up|into|out|down|off|on|to|away)\b/i.test(right))return true
 const verb=value.toLowerCase().replace(/(.)\1+/g,'$1')
 const by=/^\s+(?:(?:entirely|only|directly|mostly|jointly|originally|previously)\s+)?by\b/i.test(right)
 const knownVerb=/^(?:handled|managed|operated|administered|maintained|controlled|controled|monitored|overseen|accessed|acesed|moderated|transfered|shared|owned|run|handld|handeld|handlet|ran|held|built|made|kept|sold|bought|taken|sent|done|led|lost|used|edited|opened|created|updated|set|reviewed|verified|hacked|disabled|deleted|locked|suspended|blocked)$/.test(verb)
 if(by&&knownVerb)return true
 if(by&&/(?:ed|en)$/.test(verb)&&/^\s+by\s+(?:my|the|our|his|her|their|a|an|me|us|them)\b/i.test(right)&&!/(?:username|handle|account name)\s+(?:is|was)\s+$/i.test(left))return true
 if(knownVerb&&/^\s*(?:$|[.!?,;]|\b(?:for|with|from|until|through|since|last|yesterday)\b)/i.test(right)&&!/(?:username|handle|account name)\s+(?:is|was)\s+$/i.test(left))return true
 return /^(?:being|also|previously|curently|now|stil|personaly|mostly|usualy|formerly|once|jointly|originaly)$/.test(verb)&&/^\s+[a-z]+\s+by\b/i.test(right)
}
export function contextual(text){
 const rows=[]
 function emit(m,n,type,why,rank,relation){
  const [start,end]=m.indices[n],value=text.slice(start,end)
  if(type==='PERSON'&&/^(?:on|as|after|before|over|under|into|through|off|away)$/i.test(value))return
  if(type==='PERSON'&&(filler.test(value)||roleOnly.test(value)))return
  if(type==='USERNAME'&&(/^(?:shown|displayed|listed|printed|visible)$/i.test(value)&&/^\s+(?:in|on|under|beside)\b/i.test(text.slice(end,end+20))||status.test(value)||passiveAction(text,start,end)))return
  rows.push({start,end,value,type,why,rank,relation})
 }
 for(const m of text.matchAll(forward)){
  const prefix=text.slice(Math.max(0,m.index-45),m.index)
  const owner=/(?:my|his|her|our|their|mera|naa?|friend['’]s|frd['’]s)\s+$/i.test(prefix)
  const strong=/\b(?:is|was|were|called|named|be|as|hai)\b|[:=]/i.test(m[0].slice(m[1].length,m.indices[2][0]-m.index))
  if(!owner&&!strong&&!m[2].startsWith('@')&&!/username|handle|user id/i.test(m[1]))continue
  if(/^x$/i.test(m[1])&&!owner)continue
  if(/(?:bank|savings|current)\s*$/i.test(prefix)&&/^acc/i.test(m[1]))continue
  if(/^\d{6,}$/.test(m[2])&&/^acc/i.test(m[1]))continue
  emit(m,2,'USERNAME','Account or social profile',30)
 }
 for(const re of [reverse,bare])for(const m of text.matchAll(re)){
  if(!/^\d{6,}$/.test(m[1]))emit(m,1,'USERNAME','Account ownership cue',29)
 }
 for(const m of text.matchAll(/(?<![\p{L}\p{N}._%+-])(@[\p{L}\p{M}\p{N}_]+(?:[.-][\p{L}\p{M}\p{N}_]+)*)/dgu))emit(m,1,'USERNAME','Explicit @handle',31)
 for(const m of text.matchAll(/(?:https?:\/\/)?(?:www\.)?(?:instagram\.com|github\.com|x\.com|twitter\.com|t\.me|facebook\.com)\/([a-z0-9_]+(?:[.-][a-z0-9_]+)*)/dgi)){
  if(!/^(?:reel|p|explore|accounts|settings|stories|help|search)$/i.test(m[1]))emit(m,1,'USERNAME','Profile URL',32)
 }
 for(const m of text.matchAll(explicit)){
  const before=text.slice(Math.max(0,m.index-40),m.index),after=text.slice(m.indices[1][1],m.indices[1][1]+32)
  if(/^\s+(?:mean(?:s|ing)?|have (?:a |any )?meaning)\b/i.test(after)||/(?:meaning of|explain|translate|define)\s+(?:the\s+)?$/i.test(before))continue
  if(/(?:account|acc|user|profile|insta|instagram|handle|bank|branch|domain|बैंक|బ్యాంకు|code|mail|company)\s+$/i.test(before))continue
  if(/^(?:i am|i['’]m)/i.test(m[0])&&status.test(m[1]))continue
  emit(m,1,'PERSON','Name or introduction',10,/my\s+$/i.test(before)?'self':undefined)
 }
 for(const m of text.matchAll(relative))emit(m,2,'PERSON','Relationship cue · '+m[1],11,m[1].toLowerCase())
 for(const re of [inverted,other,broken])for(const m of text.matchAll(re))emit(m,1,'PERSON',re===broken?'Unusual word order · verify':'Sentence context',9)
 return rows
}
