// Bounded candidate extraction. Keep the original code units for labels and display.
export function localized(text){
 const hits=[]
 // Residential cues are independent of the names of buildings and localities.
 const home=/(?:मेरा पता|मेरे घर का पता|हमारा पता|నా చిరునామా|మా ఇంటి చిరునామా|నా అడ్రస్|\b(?:mera|hamara|naa?|maa?)\s+(?:ghar ka pata|pata|address|addr)\b)[ \t]*(?:(?:hai|is|है)\s+|[:=-]\s*)?([^\n।;!?]+)/dgiu
 for(const m of text.matchAll(home)){
  const start=m.indices[1][0]
  const value=m[1].split(/\.(?:\s+|$)/)[0].replace(/\s+है\s*$/u,'').trimEnd()
  if(!value||/^(?:kya|क्या|ఏమిటి|enti|what|is|hai|है)$/iu.test(value))continue
  hits.push({type:'ADDRESS',value,start,end:start+value.length,rank:48,why:'Residential address',review:'Check the address boundary before sharing.'})
 }
 function collect(re,type,why,rank=16){
  for(const m of text.matchAll(re)){
   const [start,end]=m.indices[1],value=m[1]
   if(/^(?:is|my|the|a|hai|mera|naa?|friend|frd|name|unknown|private|लोग|है|क्या|ఏమిటి|मेरी|मेरा|నా|ka|ki|ko|of|your|and|or)$/i.test(value))continue
   hits.push({start,end,value,type,why,rank,locked:rank>=90})
  }
 }
 collect(/(?:मेरे (?:दोस्त|भाई|पिता)|मेरी (?:बहन|माँ|माता)|उसका|मेरा|आपका|तुम्हारा)(?: का)? नाम\s*[:=]?\s*([\p{L}\p{M}]+)/dgu,'PERSON','Hindi name cue')
 collect(/(?:నా|మా|అతని|ఆమె|మీ)(?:\s+(?:స్నేహితుడి|అన్న|తమ్ముడి|నాన్న|అమ్మ|అక్క|చెల్లి))?\s+పేరు\s*[:=]?\s*([\p{L}\p{M}]+)/dgu,'PERSON','Telugu name cue')
 collect(/(?:నన్ను|मुझे)\s+([\p{L}\p{M}]+)\s+(?:అని పిలు|बुलाते)/dgu,'PERSON','Preferred name')
 collect(/\b(?:mera|meri|mere|uska)(?:\s+(?:dost|bhai|behen|frd|friend|papa|maa)(?: ka| ki)?)?\s+(?:naam|nam)\s+(?:hai\s+)?([\p{L}\p{M}]+)/dgiu,'PERSON','Hinglish name cue')
 collect(/\b(?:naa?|maa?)\s+(?:(?:anna|akka|dost|thammudi|nanna|frnd|frd|friend)\s+)?peru\s+([\p{L}\p{M}]+)/dgiu,'PERSON','Telugu name cue')
 collect(/(?:मेरा (?:घर|शहर)|मैं(?: अभी)?|మా ఇల్లు|నా ఇల్లు|నా ఊరు|నేను(?: ఇప్పుడు)?)\s+([\p{L}\p{M}]+\u200c?)(?=\s+(?:में|है|లో|ఉంది)|[.?!]|$)/dgu,'CITY','Personal location')
 collect(/(?:\b(?:nenu|mai|main|mera ghar|maa illu)(?: abhi| ippudu)?)\s+([\p{L}\p{M}]+)\s+(?:me|mein|lo)\b/dgiu,'CITY','Personal location')
 collect(/(?:मेरा पासवर्ड|నా పాస్వర్డ్|naa? password|mera password)\s*[:=]?\s*([^\s]+)/dgiu,'SECRET','Private credential',102)
 collect(/(?:मेरा (?:यूजर नेम|इंस्टा आईडी|यूजर आईडी)|నా ఖాతా పేరు|నా ఇన్స్టా ఐడి|mera insta id|naa? insta id)\s*[:=]?\s*(@?[\p{L}\p{M}\d_]+(?:[.-][\p{L}\p{M}\d_]+)*)/dgiu,'USERNAME','Social identity',33)
 collect(/(?:^|\s)([\p{L}\p{M}]+)\s+(?:को (?:पत्र|बधाई|धन्यवाद|ईमेल|संदेश)|के लिए (?:कविता|जन्मदिन|संदेश)|కి (?:లేఖ|సందేశం|జన్మదిన|ధన్యవాదాలు|మెయిల్)|కోసం (?:కవిత|సందేశం)|ki (?:letter|message|mail|birthday|invitation)|ko (?:letter|mail|birthday|thanks|invite)|ke liye (?:message|bio|poem))(?=\s|$|[.!?])/dgiu,'PERSON','Possible message recipient',11)
 collect(/\b(?:my (?:frd|friend|brother|sister) is called|friends? call me|my preferred name is|you can call me)\s+([\p{L}\p{M}'’-]+)/dgiu,'PERSON','Personal introduction',12)
 // Recipient positions are proposed using message cues. The downstream model checks intent.
 const greetings=/(?:message|letter|apology|request|greeting|invite|thank|wish|wishes|email|bio|invitation|poem|संदेश|पत्र|निमंत्रण|बधाई|माफी|లేఖ|సందేశం|కవిత|ధన్యవాదాలు|ఆహ్వానం|శుభాకాంక్షలు|క్షమాపణ)/iu
 if(greetings.test(text)){
  const receiver=/(?:^|\s)([\p{L}\p{M}'’-]{2,40})\s+(?:को|से|के लिए|కి|కు|కోసం|ko|se|ke liye|ki|kosam)\s+([^.!?;\n]{1,65})/dgiu
  const skip=/^(?:me|my|you|us|your|his|her|the|our|a|an|myself|email|someone|all|friends|him|them|team|everyone|whom|anyone|bank|please|thanks|school|college|घर|सब|मुझे|उस|उसे|आप|मेरे|दोस्त|నా|మీ|నాకు|అతని|maa|na|naa|mera|meri|mere|dost|friend|frd|apology|class|staff|parents|manager|customer|support)$/i
  const candidate=(m,n)=>{
   const [start,end]=m.indices[n],value=m[n]
   if(skip.test(value))return
   hits.push({start,end,value,type:'PERSON',rank:8,why:'Possible recipient · verify',recipient:true})
  }
  for(const m of text.matchAll(receiver))if(greetings.test(m[2]))candidate(m,1)
  for(const m of text.matchAll(/\b(?:letter|message|apology|request|greeting|invitation|email|bio|poem|wish|wishes)(?:\s+(?:message|letter|note))?\s+(?:to|for)\s+([\p{L}\p{M}'’-]{2,40})/dgiu))candidate(m,1)
 }
 collect(/(?:^|\s)([\p{L}\p{M}'’-]{2,40})\s+is\s+(?:where (?:my |our )?(?:[\p{L}]+\s+){0,2}(?:live|lives|reside|resides|stay|stays|grew up)|my (?:birthplace|home town|hometown|home city))\b/dgiu,'CITY','Personal location',17)
 collect(/\b(?:my (?:family|parents|relatives) (?:live|lives|reside|stay) (?:in|near)|we (?:settled in|relocated to|moved to)|i grew up in|my home city is)\s+([\p{L}\p{M}]+)/dgiu,'CITY','Personal location',17)
 collect(/\b(?:people call me|(?:my )?friends (?:usually )?call me|everyone knows me as|i am known as|my nickname is|my surname is|refer to me as|i introduce myself as|i go by the name)\s+([\p{L}\p{M}'’-]+)/dgiu,'PERSON','Identity or nickname',15)
 collect(/(?:मेरा नाम लोग|मेरा पूरा नाम|मेरा उपनाम|मुझे|मुझको|मेरी पहचान|मेरा नाम है)\s+([\p{L}\p{M}]+)(?=\s+(?:लिखते|कहते|जानते|बुलाते|है|नाम)|$)/dgu,'PERSON','Name or alias',19)
 collect(/\bmujhe\s+(?:sab\s+)?([\p{L}\p{M}]+)\s+(?:bula\p{L}*|kehte|bolte|kehkar|ke naam)\b/dgiu,'PERSON','Name or alias',17)
 collect(/\bnannu\s+(?:andaru\s+)?([\p{L}\p{M}]+)\s+(?:ani|antaru|pilu\p{L}*)\b/dgiu,'PERSON','Name or alias',17)
 collect(/(?:నన్ను అందరూ|నా పూర్తి పేరు|నా ముద్దు పేరు)\s+([\p{L}\p{M}]+)/dgu,'PERSON','Name or alias',17)
 collect(/\b(?:hum|memu|maa family|mera parivar)\s+([\p{L}\p{M}]+)\s+(?:lo|me|mein)\b/dgiu,'CITY','Personal location',15)
 return hits
}
