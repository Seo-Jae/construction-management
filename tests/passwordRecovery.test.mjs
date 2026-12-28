import test from 'node:test';
import assert from 'node:assert/strict';
import { passwordRecovery, sendResetEmail, resetError } from '../src/utils/passwordRecovery.js';
import { readFileSync } from 'node:fs';

const user = { id: 'example', email: 'staff@example.invalid' };
const ok = { data: { user, session: { user } } };
function mock(result = ok) {
  const calls = [];
  const auth = {
    verifyOtp: async args => { calls.push(args); return result; },
    updateUser: async args => { calls.push(args); return { data: { user } }; },
    signOut: async args => { calls.push(args); },
  };
  return { calls, auth, flow: passwordRecovery(() => auth) };
}

test('self-service and admin send only to the normalized address and hide unknown addresses', async () => {
  const recipients = [];
  const auth = { resetPasswordForEmail: async email => {
    recipients.push(email);
    return { error: { code: 'user_not_found' } };
  } };
  await sendResetEmail(auth, ' STAFF@EXAMPLE.INVALID ');
  assert.deepEqual(recipients, [user.email]);
  await assert.rejects(sendResetEmail(auth, ' '));
  assert.match(resetError({status:429},'email'), /잠시 후/);
});

test('recovery verifies leading zeros, updates only password, and closes the isolated session', async () => {
  const { flow, calls } = mock();
  await flow.verify(user.email, '012345');
  await flow.change('new-value', 'new-value');
  assert.deepEqual(calls, [
    {email:user.email, token:'012345', type:'recovery'}, {password:'new-value'}, {scope:'local'},
  ]);
  await assert.rejects(flow.change('new-value', 'new-value'));
});

test('incorrect, expired, missing and mismatched sessions cannot change credentials', async () => {
  for (const reply of [{error:{code:'otp_expired'}}, {data:{user}},
    {data:{user,session:{user:{id:'wrong'}}}}, {data:{...ok.data,user:{...user,email:'wrong@example.invalid'}}}]) {
    const {flow,calls} = mock(reply);
    await assert.rejects(flow.verify(user.email, '123456'));
    await assert.rejects(flow.change('new-value', 'new-value'));
    assert(!calls.some(v => v.password));
  }
});

test('cancel, invalid input, and retry after weak password never grant login access', async () => {
  const {flow,calls,auth} = mock();
  await assert.rejects(flow.verify(user.email, '12345'));
  assert.equal(calls.length,0);
  await flow.verify(user.email, '000007');
  await assert.rejects(flow.change('short','short'));
  await assert.rejects(flow.change('new-value','different'));
  auth.updateUser = async () => ({error:{code:'weak_password'}});
  await assert.rejects(flow.change('new-value','new-value'));
  await flow.cancel();
  assert.deepEqual(calls.at(-1),{scope:'local'});
  await assert.rejects(flow.change('new-value','new-value'));
});

test('email directs the member to the code input without generating a login link', () => {
  const html = readFileSync(new URL('../supabase/templates/reset-password.html',import.meta.url),'utf8');
  assert.match(html,/받은 인증번호 입력/);
  assert.equal(html.match(/{{ \.Token }}/g)?.length,1);
  assert.doesNotMatch(html,/ConfirmationURL|TokenHash|href=/);
});
