import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {jsx,jsxs} from 'react/jsx-runtime';
function load(file,modules={}){
 const exports={};const code=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020,jsx:ts.JsxEmit.ReactJSX}}).outputText;
 vm.runInNewContext(code,{exports,encodeURIComponent,require:name=>{assert.ok(name in modules,name);return modules[name];}});return exports;
}
const contact=load('components/legal/contact.ts');
assert.match(contact.FEN_CONTACT_EMAIL,/^[^\s@]+@[^\s@]+\.[^\s@]+$/);
const subject='FEN complaint or appeal';const url=new URL(contact.fenContactLink(subject));
assert.equal(url.protocol,'mailto:');assert.equal(url.pathname,contact.FEN_CONTACT_EMAIL);assert.equal(url.searchParams.get('subject'),subject);assert.equal(url.searchParams.has('body'),false);
const theme=load('components/ui/theme.ts').lightTheme;
const {LegalScreen}=load('components/legal/LegalScreen.tsx',{
 'react':{useMemo:fn=>fn()},'react/jsx-runtime':{jsx,jsxs},
 'react-native':{Pressable:'Pressable',ScrollView:'ScrollView',Text:'Text',View:'View',StyleSheet:{create:x=>x}},
 'expo-router':{Link:'Link',router:{back(){}}},'../ui/Premium':{Card:'Card',PageHeader:'PageHeader'},
 '../ui/ThemeProvider':{useTheme:()=>theme},'./contact':contact,
});
function flat(n){if(Array.isArray(n))return n.flatMap(flat);if(!n?.props)return [];return [n,...flat(n.props.children)];}
const pages=load('components/legal/legalContent.ts').legalPages;
for(const page of Object.values(pages)){
 const nodes=flat(LegalScreen({page}));const links=nodes.filter(n=>n.type==='Link'&&n.props.href.startsWith('mailto:'));
 assert.equal(links.length,3,'support/appeal/privacy routes available on every legal page without sign-in');
 assert.ok(nodes.some(n=>n.type==='Text'&&n.props.selectable&&n.props.children===contact.FEN_CONTACT_EMAIL));
 assert.ok(nodes.some(n=>typeof n.props.children==='string'&&n.props.children.includes('You do not need an account')));
 assert.ok(nodes.some(n=>typeof n.props.children==='string'&&n.props.children.includes('Do not send passwords')));
}
console.log('Public contact tests passed: email links, safe subjects, copyable address, support/appeal/privacy access without an account.');
