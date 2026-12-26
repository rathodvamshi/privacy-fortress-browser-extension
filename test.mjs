import assert from 'node:assert/strict'
import {scan,render} from './extension/engine.mjs'
const run=t=>render(t,scan(t))
const cases=[
['my frd name is rahul','my frd name is [PERSON_1]'],
['my rahul name is','my [PERSON_1] name is'],
['Rahul is my name','[PERSON_1] is my name'],
['My name is R A H U L','My name is [PERSON_1]'],
['Na frd peru Sainath','Na frd peru [PERSON_1]'],
['मेरा नाम राहुल है','मेरा नाम [PERSON_1] है'],
['నా పేరు రాహుల్','నా పేరు [PERSON_1]'],
['I love Hyderabad','I love Hyderabad'],
['I live in Hyderabad','I live in [CITY_1]'],
['My password is Rahul','My password is [SECRET_1]'],
['What does the name Rahul mean?','What does the name Rahul mean?'],
['My name is Rahul. Rahul met Arjun.','My name is [PERSON_1]. [PERSON_1] met [PERSON_2].'],
['My brother Rahul called another Rahul','My brother [PERSON_1] called another [PERSON_2]'],
['🙂 My name is Rahul','🙂 My name is [PERSON_1]'],
['[PERSON_1] My name is Rahul','[PERSON_1] My name is [PERSON_2]'],
['Email demo@example.com','Email [EMAIL_1]'],
['98765 43210','[PHONE_1]'],
['Distance from Hyderabad to Warangal','Distance from Hyderabad to Warangal'],
['Account number is 123456789012','Account number is [ACCOUNT_1]']]
for(const [t,want] of cases)assert.equal(run(t).output,want,t)
assert.equal(run('My name is Rahul').restore('Hi [PERSON_1] [PERSON_99]'),'Hi Rahul [PERSON_99]')
assert.equal(run('OTP: 123456').restore('[SECRET_1]'),'[SECRET_1]')
assert.throws(()=>scan('a'.repeat(50001)))
assert.equal(render('raw',scan('raw',[{start:0,end:3}])).output,'[PRIVATE_1]')
const t='SBIN0001234',r=scan(t);r[0].action='bank';assert.equal(render(t,r).output,'SBIN')
assert.ok(run('Rahul\nMy password is Rahul').issues.length)
const extra=[
 ['my insta account was rathod','my insta account was [USERNAME_1]'],
 ['my insta account name was rathod','my insta account name was [USERNAME_1]'],
 ['my insta account name was changed to rh_1','my insta account name was changed to [USERNAME_1]'],
 ['my name was rathod','my name was [PERSON_1]'],
 ['my frd name was rathod','my frd name was [PERSON_1]'],
 ['rathod was my insta account','[USERNAME_1] was my insta account'],
 ['My instagram username is @rathod. rathod was my insta username','My instagram username is [USERNAME_1]. [USERNAME_1] was my insta username'],
 ['My name is Rahul. My friend Rahul lives here','My name is [PERSON_1]. My friend [PERSON_2] lives here'],
 ['my account was hacked','my account was hacked'],
 ['my instagram account was suspended','my instagram account was suspended'],
 ['my insta account was locked','my insta account was locked'],
 ['How do I change my Instagram username?','How do I change my Instagram username?'],
 ['My email is name@example.org','My email is [EMAIL_1]'],
 ['my password was rathod','my password was [SECRET_1]'],
 ['My IFSC was SBIN0001234','My IFSC was [IFSC_1]'],
 ['My account number was 123456789012','My account number was [ACCOUNT_1]'],
 ['My username is a.b, my other username is ab','My username is [USERNAME_1], my other username is [USERNAME_2]'],
 ['https://instagram.com/rathod_12/','https://instagram.com/[USERNAME_1]/'],
 ['My brother Rahul called my manager Rahul. My brother Rahul called.','My brother [PERSON_1] called my manager [PERSON_2]. My brother [PERSON_1] called.'],
 ['my insta account name was “rathod”.','my insta account name was “[USERNAME_1]”.'],
 ['🙂 my username was rathod','🙂 my username was [USERNAME_1]'],
 ['my instagram account was rathod. My name is Rahul.','my instagram account was [USERNAME_1]. My name is [PERSON_1].']
]
for(const p of ['Instagram','insta','IG','facebook','telegram','github','discord','snapchat','linkedin'])
 for(const f of ['account','account name','username','id','handle'])
  for(const v of ['is','was','used to be',':']){
   const prefix='my '+p+' '+f+' '+v+' '
   extra.push([prefix+'v.r_27!',prefix+'[USERNAME_1]!'])
  }
for(const [t,want] of extra)assert.equal(run(t).output,want,t)
assert.equal(run('my insta account was rathod').restore('Hi [USERNAME_1]'),'Hi rathod')
assert.ok(run('my insta account was locked').warnings.length)
assert.ok(run('Find my instagram username: rathod').warnings.length)
assert.ok(run('I live in Hyderabad. Find colleges in Hyderabad').warnings.length)
assert.throws(()=>render('My password was demo',scan('My password was demo').map(r=>({...r,action:'keep'}))))
const actions=[
 ['my insta account was handdled by my frd','my insta account was handdled by my frd'],
 ['my insta account was handled by my friend Rahul','my insta account was handled by my friend [PERSON_1]'],
 ['my insta account was managed by @Vamshi','my insta account was managed by [USERNAME_1]'],
 ['my insta account was @handled by my friend','my insta account was [USERNAME_1] by my friend'],
 ['my insta account name was rathod and was handled by my friend Rahul','my insta account name was [USERNAME_1] and was handled by my friend [PERSON_1]'],
 ['my insta account was handdled by my frd. My username is @handdled','my insta account was handdled by my frd. My username is [USERNAME_1]'],
 ['my instagram username was ahmed by mistake','my instagram username was [USERNAME_1] by mistake'],
 ['my username was handled','my username was [USERNAME_1]']
]
for(const verb of ['handled','handdled','handlled','managed','run','operated','maintained','controlled','accessed','moderated','administered'])
 for(const cue of ['my insta account was','my account is','my Instagram profile has been']){
  const input=cue+' '+verb+' by my frd'
  actions.push([input,input])
 }
for(const [t,want] of actions)assert.equal(run(t).output,want,t)
assert.deepEqual(run(actions[0][0]).warnings,[])
assert.equal(scan(actions[0][0]).length,0)
console.log(cases.length+13+extra.length+actions.length,'checks passed')
