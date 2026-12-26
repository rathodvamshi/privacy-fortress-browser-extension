import assert from 'node:assert/strict'
import {scan} from './extension/engine.mjs'
import {review} from './extension/review.mjs'
import {ownerView} from './extension/references.mjs'
const cases=[
 ['My friend is Virat Kohli.','My friend is [PERSON_1].'],
 ['my frnd is shreyas ghosh. his handle is @odd_111','my frnd is [PERSON_1]. his handle is [USERNAME_1]'],
 ['My cousin is anita rao and my teacher is Sunita Patel.','My cousin is [PERSON_1] and my teacher is [PERSON_2].'],
 ['मेरा नाम अनन्या राव है। मेरे दोस्त का नाम करण शाह है।','मेरा नाम [PERSON_1] है। मेरे दोस्त का नाम [PERSON_2] है।'],
 ['నా పేరు సాయి కుమార్. నా స్నేహితుడి పేరు రవి శర్మ.','నా పేరు [PERSON_1]. నా స్నేహితుడి పేరు [PERSON_2].'],
 ['मेरा पता मकान 42, गुलमोहर मार्ग, भोपाल 462001 है। पत्र लिखो।','मेरा पता [ADDRESS_1] है। पत्र लिखो।'],
 ['నా చిరునామా ఫ్లాట్ 42, నీలిమ అపార్ట్మెంట్స్, వరంగల్ 506001. సహాయం చేయండి.','నా చిరునామా [ADDRESS_1]. సహాయం చేయండి.'],
 ['mera address hai 21, Lake View Road, Surat 395001. help','mera address hai [ADDRESS_1]. help'],
 ['naa address 12 Lotus street, Vijayawada 500001. help','naa address [ADDRESS_1]. help'],
 ['na frnd peru Venu bro','na frnd peru [PERSON_1] bro'],
 ['Tell me about Virat Kohli.','Tell me about Virat Kohli.']
]
for(const [text,want] of cases){
 const rows=scan(text),p=review(text,rows)
 assert.equal(p.release(text,false),want)
 assert.ok(rows.every(x=>x.certainty))
}
for(const t of ['mail demo@example.org','PAN ABCDE1234F','phone 9887712345','OTP 123456','account 123456789012','[PERSON_1] Rao.']){
 // Simulate the primary detector missing every span.
 const p=review(t,[])
 assert.ok(!p.eligible,t)
 assert.throws(()=>p.release(t,false))
}
const combo='I am 42 years old, married, a designer with knee pain.'
assert.match(review(combo,scan(combo)).warnings.join(' '),/clues/)
const intent='Do not translate this'
assert.match(review(intent,scan(intent,[{start:0,end:6}])).warnings.join(' '),/constraint/)
const pair=scan('My friend is Meera Das and my sister is Aruna Bose. Her email is sara@example.org.')
assert.ok(ownerView(pair.at(-1)).unclear)
console.log('11 prompt checks, 6 simulated misses, combination, meaning and ambiguity checks passed')
