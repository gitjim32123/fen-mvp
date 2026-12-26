import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
let session={user:{id:'fixture'}}, resetError=null, updateError=null;
const calls=[];
const auth={
 resetPasswordForEmail:async(...args)=>{calls.push(['request',...args]);return {error:resetError};},
 getSession:async()=>({data:{session},error:null}),
 updateUser:async(values)=>{calls.push(['update',values]);return {error:updateError};},
 setSession:async(values)=>{calls.push(['session',values]);session={user:{id:'recovered'}};return {error:null};},
 exchangeCodeForSession:async(code)=>{calls.push(['code',code]);session={user:{id:'recovered'}};return {error:null};},
};
const exports={};
vm.runInNewContext(ts.transpileModule(readFileSync('lib/passwordRecovery.ts','utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS}}).outputText,{exports,URL,URLSearchParams,require:()=>({supabase:{auth}})});
await exports.requestPasswordReset(' fixture@example.invalid ','https://fen.example/auth/reset-password');
assert.deepEqual(JSON.parse(JSON.stringify(calls[0])),['request','fixture@example.invalid',{redirectTo:'https://fen.example/auth/reset-password'}]);
await assert.rejects(exports.requestPasswordReset('bad email','https://fen.example'),/valid email/);
assert.equal(calls.length,1);
resetError=Error('Email rate limit');
await assert.rejects(exports.requestPasswordReset('fixture@example.invalid','https://fen.example'),/rate limit/);
resetError=null;
await assert.rejects(exports.saveRecoveredPassword('short','short'),/at least 12/);
await assert.rejects(exports.saveRecoveredPassword('new-password','different'),/do not match/);
session=null;
await assert.rejects(exports.saveRecoveredPassword('new-password','new-password'),/expired/);
assert.equal(calls.filter(c=>c[0]==='update').length,0);
assert.equal(await exports.restoreRecoverySession(),false);
assert.equal(await exports.restoreRecoverySession('fen:///auth/reset-password#type=recovery&access_token=synthetic-access&refresh_token=synthetic-refresh'),true);
await exports.saveRecoveredPassword('new-password','new-password');
assert.equal(calls.filter(c=>c[0]==='update').length,1);
updateError=Error('Session expired');
await assert.rejects(exports.saveRecoveredPassword('new-password','new-password'),/Session expired/);
session=null;
assert.equal(await exports.restoreRecoverySession('fen:///auth/reset-password?code=synthetic-code'),true);
assert.ok(calls.some(c=>c[0]==='code'&&c[1]==='synthetic-code'));
const screen=readFileSync('app/auth/reset-password.tsx','utf8');
assert.match(screen,/saveRecoveredPassword\(password, confirmation\)/);
assert.match(screen,/subscription\.unsubscribe\(\)/);
assert.match(screen,/savingRef\.current/);
console.log('Password recovery tests passed: redirect, validation, session restore, expired links and update errors.');
