import {describe,it,expect,vi,beforeEach} from 'vitest';
import {createHash} from 'node:crypto';
import type {Pool} from 'pg';
import type {IncomingMessage,ServerResponse} from 'node:http';
import {criarAutenticacaoHub} from '../../src/lib/atendimento/operacao-autenticacao-hub';
vi.mock('server-only',()=>({}));
const origem='https://atendimento.grazinghub.com.br';
const sha=(s:string)=>createHash('sha256').update(s).digest('hex');
const passe='p'.repeat(43);

describe('entrada pelo HUB: passe de uso único conferido na view central',()=>{
 let usuario:Record<string,unknown>,passes:Map<string,{usuario_id:string;sessao_versao:number}>,vinculos:Map<string,boolean>,sessoes:Map<string,{hub_usuario_id:string;versao:number}>,viewAusente:boolean,auth:ReturnType<typeof criarAutenticacaoHub>;
 const resposta=()=>{const cabecalhos:Record<string,string>={};return {res:{setHeader:(n:string,v:string)=>{cabecalhos[n]=v;}} as unknown as ServerResponse,cabecalhos};};
 const cookieDe=(cabecalhos:Record<string,string>)=>/^donatella_operacao_v2=([a-zA-Z0-9_-]{43}); Path=\/; HttpOnly; SameSite=Lax; Secure; Max-Age=28800$/.exec(cabecalhos['Set-Cookie']??'')?.[1]??null;
 beforeEach(()=>{
  usuario={id:'fixture-hub',nome:'Pessoa fictícia',email:'fixture@example.invalid',senhaHash:'x',senhaDefinida:true,ativo:true,excluido:false,sessaoVersao:3,perfilId:'perfil-ficticio',perfilSistema:null,permissoes:{'crm.atendimento':['visualizar']},excecoes:{},permissoesGranulares:true};
  passes=new Map([[sha(passe),{usuario_id:'fixture-hub',sessao_versao:3}]]);vinculos=new Map();sessoes=new Map();viewAusente=false;
  const central={query:async(sql:string,p:unknown[])=>{
   if(sql.includes('entrada_hub')){if(viewAusente)throw Object.assign(Error('relation does not exist'),{code:'42P01'});const l=passes.get(String(p[0]));return {rows:l?[l]:[]};}
   return {rows:p[0]===usuario.id?[usuario]:[]};
  }};
  const local={query:async(sql:string,p:unknown[]=[])=>{
   if(sql.startsWith('INSERT INTO atendimento_acesso.vinculo')){if(!vinculos.has(String(p[0])))vinculos.set(String(p[0]),true);return {rowCount:1,rows:[]};}
   if(sql.includes('FROM atendimento_acesso.vinculo'))return {rowCount:vinculos.get(String(p[0]))?1:0,rows:[]};
   if(sql.startsWith('INSERT INTO atendimento_acesso.sessao')){if(sessoes.has(String(p[0])))return {rowCount:0,rows:[]};sessoes.set(String(p[0]),{hub_usuario_id:String(p[1]),versao:Number(p[2])});return {rowCount:1,rows:[]};}
   if(sql.includes('FROM atendimento_acesso.sessao')){const s=sessoes.get(String(p[0]));return {rowCount:s?1:0,rows:s?[s]:[]};}
   return {rowCount:0,rows:[]};
  }};
  auth=criarAutenticacaoHub({central:central as unknown as Pool,local:local as unknown as Pool,origem,csrfSecret:'f'.repeat(40)});
 });
 it('abre a sessão de quem veio do HUB, cria o vínculo técnico e o cookie autentica',async()=>{
  const {res,cabecalhos}=resposta();
  expect(await auth.entrarPeloHub(res,passe)).toBe(true);
  const token=cookieDe(cabecalhos);expect(token).not.toBeNull();expect(token).not.toBe(passe);
  expect(sessoes.get(sha(token!))).toEqual({hub_usuario_id:'fixture-hub',versao:3});expect(vinculos.get('fixture-hub')).toBe(true);
  const i=await auth.autenticar({headers:{cookie:'donatella_operacao_v2='+token}} as IncomingMessage);
  expect(i).toMatchObject({id:'fixture-hub',sessaoVersao:3});expect(i!.permissoes).toContain('consultar');
 });
 it('o mesmo passe não abre uma segunda sessão nem emite outro cookie',async()=>{
  expect(await auth.entrarPeloHub(resposta().res,passe)).toBe(true);
  const segunda=resposta();expect(await auth.entrarPeloHub(segunda.res,passe)).toBe(false);
  expect(segunda.cabecalhos['Set-Cookie']).toBeUndefined();expect(sessoes.size).toBe(1);
 });
 it('recusa passe ausente, malformado ou desconhecido',async()=>{
  for(const p of [null,undefined,'',['x'],'curto',passe+'x','!'.repeat(43),'x'.repeat(43)]){const r=resposta();expect(await auth.entrarPeloHub(r.res,p)).toBe(false);expect(r.cabecalhos['Set-Cookie']).toBeUndefined();}
  expect(sessoes.size).toBe(0);
 });
 it('recusa conta inativa, excluída, sem senha definida, sem permissão ou com sessão do HUB já revogada',async()=>{
  for(const mudar of [()=>{usuario.ativo=false;},()=>{usuario.excluido=true;},()=>{usuario.senhaDefinida=false;},()=>{usuario.permissoes={};},()=>{usuario.sessaoVersao=4;}]){
   Object.assign(usuario,{ativo:true,excluido:false,senhaDefinida:true,sessaoVersao:3,permissoes:{'crm.atendimento':['visualizar']}});mudar();
   const r=resposta();expect(await auth.entrarPeloHub(r.res,passe)).toBe(false);expect(r.cabecalhos['Set-Cookie']).toBeUndefined();
  }
  expect(sessoes.size).toBe(0);expect(vinculos.size).toBe(0);
 });
 it('preserva o vínculo revogado explicitamente',async()=>{
  vinculos.set('fixture-hub',false);const r=resposta();
  expect(await auth.entrarPeloHub(r.res,passe)).toBe(false);expect(vinculos.get('fixture-hub')).toBe(false);expect(sessoes.size).toBe(0);
 });
 it('antes da migration do HUB a view ausente equivale a passe ausente',async()=>{
  viewAusente=true;expect(await auth.entrarPeloHub(resposta().res,passe)).toBe(false);
 });
});
