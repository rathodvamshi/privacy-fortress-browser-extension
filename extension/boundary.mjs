const endWords=new Set(('bro bhai dude anna akka sir madam is was are has have am my and or a an but at by in from on to with of no here not hi hello today tomorrow yesterday said called phoned visited met went goes works moved stays spoke lives lived saw arrived came asked uses sent replied joined wrote texted emailed gave wants shared will can just please now needs told got did knows for about back this that who whom which what how where why should suggests also needs brother sister friend teacher doctor name dr mr ms email phone number address help write tell find suggest his her their he she they i it we you us me ka ki ke hai hain hu ho ko bhi se mein ne aur peru naa na lo ni undi ani garu जी है हूँ हैं था थी का की के मेरे मेरा मेरी और में ने को से रहता रहती मुझे वो वह का भी नाम से यह दिल्ली గారు నేను నా మా పేరు మరియు అని తో లో కి కు ఒక ఉన్నారు ఉంటుంది ఉంటాడు').split(' '))
export function features(first,next,after){
 const word=next.toLowerCase()
 const script=s=>/[\u0900-\u097f]/.test(s)?'hi':/[\u0c00-\u0c7f]/.test(s)?'te':'latin'
 const tail=after.trimStart().match(/^[\p{L}\p{M}]+/u)?.[0]||''
 return ['bias','case='+(/^\p{Lu}/u.test(next)?'cap':script(next)),'same='+(script(first)===script(next)),
 'stop='+endWords.has(word),'tail='+(tail?endWords.has(tail.toLowerCase())?'cue':'word':'end'),
 'ending='+word.slice(-3),'word='+word,'short='+(next.length<3)]
}
