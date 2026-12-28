import test from 'node:test';
import assert from 'node:assert/strict';
import {registrationFlow,codeDigits,signupError} from '../src/utils/signupEmail.js';

const email='test@example.invalid';
const user={id:'1',email,identities:[{}]};
const session={user};
const credentials={email,password:'for-test',options:{data:{registration_kind:'new'}}};

test('mail signup preserves application metadata, resend does not create a second user',async()=>{
  const calls=[];
  const flow=registrationFlow(()=>({
    signUp:async data=>{calls.push(data);return {data:{user,session:null}};},
    resend:async data=>{calls.push(data);return {data:{}};},
  }));
  assert.equal(await flow.submit(credentials),'verify');
  await flow.resend(email);
  assert.deepEqual(calls,[credentials,{type:'signup',email}]);
});

test('confirmation accepts six digits including leading zeroes, releases only its temporary session',async()=>{
  const calls=[];
  const flow=registrationFlow(()=>({
    verifyOtp:async data=>{calls.push(data);return {data:{session,user:{...user,email_confirmed_at:'2026-12-28'}}};},
    signOut:async opts=>calls.push(opts),
  }));
  for(const value of ['','12345','1234567','12a456'])await assert.rejects(flow.confirm(email,value));
  await flow.confirm(email,codeDigits(' 012 345 '));
  assert.deepEqual(calls,[{email,token:'012345',type:'email'},{scope:'local'}]);
});

test('a rejected code, missing verification or mismatched email never completes registration',async()=>{
  for(const reply of [{error:{status:403,code:'otp_expired'}},{data:{user}},
    {data:{user:{...user,email:'other@example.invalid',email_confirmed_at:'2026-12-28'}}}]){
    const flow=registrationFlow(()=>({verifyOtp:async()=>reply}));
    await assert.rejects(flow.confirm(email,'123456'));
  }
  assert.match(signupError({status:429},true),/잠시 후/);
  assert.match(signupError({code:'otp_expired'},true),/만료/);
});

test('autoconfirmed and duplicate accounts retain existing login behavior',async()=>{
  let signedOut=0;
  const flow=registrationFlow(()=>({signUp:async()=>({data:{session,user}}),
    signOut:async()=>{signedOut++;}}));
  assert.equal(await flow.submit(credentials),'submitted');
  assert.equal(signedOut,1);
  const duplicate=registrationFlow(()=>({signUp:async()=>({data:{user:{...user,identities:[]}}})}));
  assert.equal(await duplicate.submit(credentials),'duplicate');
});

test('30 independent mock applicants, resends and verification keep account/code pairs isolated',async()=>{
  const sent=[],verified=[];
  const flow=registrationFlow(()=>({
    signUp:async({email})=>{sent.push(email);return {data:{user:{...user,email}}};},
    resend:async({email})=>{sent.push(email);return {data:{}};},
    verifyOtp:async({email,token})=>{
      assert.equal(email,'worker'+Number(token)+'@example.invalid');
      verified.push(email);
      return {data:{user:{...user,email,email_confirmed_at:'2026-12-28'},session}};
    },signOut:async()=>{},
  }));
  await Promise.all(Array.from({length:30},async(_,i)=>{
    const address='worker'+i+'@example.invalid';
    assert.equal(await flow.submit({...credentials,email:address}),'verify');
    await flow.resend(address);
    await flow.confirm(address,String(i).padStart(6,'0'));
  }));
  assert.equal(sent.length,60);
  assert.equal(new Set(verified).size,30);
});
