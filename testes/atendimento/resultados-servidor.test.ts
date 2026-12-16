import {readFileSync} from 'node:fs';
import type {IncomingMessage,ServerResponse} from 'node:http';
import {describe,expect,it,vi} from 'vitest';
vi.mock('server-only',()=>({}));
import {ServicoResultadosOperacao,criarExtensaoResultados} from '../../src/lib/atendimento/operacao-resultados-servidor';
import {leituraDelegadaPermitida} from '../../src/lib/atendimento/operacao-acesso-delegado';
import {statusErroOperacao} from '../../src/lib/atendimento/operacao-status-erro';
import type {RepositorioOperacaoPg} from '../../src/lib/atendimento/operacao-repositorio-pg';
import type {IdentidadeOperacao} from '../../src/lib/atendimento/operacao-tipos';
// As consultas são provadas em resultados-banco.ts, com PostgreSQL.
const pessoa:IdentidadeOperacao={id:'fixture',nome:'Pessoa fictícia',perfilId:'fixture',sessaoVersao:1,permissoes:[]};
function ambiente(o:{permitido?:boolean;tabela?:boolean}={}){
 const query=vi.fn(async(sql:string)=>({rows:[],rowCount:sql.includes('pg_attribute')&&o.tabela!==false?1:0}));
 const exigir=vi.fn(async()=>{if(o.permitido===false)throw Error('OPERACAO_ACESSO_NEGADO');});
 const repo={exigir,transacao:(f:(tx:unknown)=>unknown)=>f({query})} as unknown as RepositorioOperacaoPg;
 return {query,exigir,servico:new ServicoResultadosOperacao({repo,empresaId:'grazing',agora:()=>new Date('2026-12-16T18:00:00Z')})};
}
const pedir=(extensao:ReturnType<typeof criarExtensaoResultados>,url:string,method='GET')=>extensao({url,method} as IncomingMessage,{} as ServerResponse,pessoa);

describe('rota da aba Resultados',()=>{
 it('atende só a própria leitura e deixa o resto para as outras áreas',async()=>{
  const a=ambiente(),e=criarExtensaoResultados(a.servico);
  for(const [url,metodo] of [['/api/atendimento/operacao/resultados','POST'],['/api/atendimento/operacao/resultados/x','GET'],['/api/atendimento/operacao/disparos','GET']])expect(await pedir(e,url,metodo)).toBe(false);
  expect(a.query).not.toHaveBeenCalled();
 });
 it('confere a permissão antes de ler qualquer tabela',async()=>{
  const a=ambiente({permitido:false});await expect(pedir(criarExtensaoResultados(a.servico),'/api/atendimento/operacao/resultados?periodo=30d')).rejects.toThrow('OPERACAO_ACESSO_NEGADO');
  expect(a.exigir).toHaveBeenCalledWith(expect.anything(),pessoa,'configuracao.visualizar');expect(a.query).not.toHaveBeenCalled();
 });
 it('recusa período inválido antes de ler e avisa quando falta a SQL',async()=>{
  const a=ambiente();for(const q of ['','periodo=ano','periodo=personalizado&de=2026-12-10','periodo=personalizado&de=2026-12-10&ate=2026-12-17','periodo=30d&de=2026-12-01'])await expect(a.servico.painel(pessoa,new URLSearchParams(q))).rejects.toThrow('OPERACAO_PERIODO_INVALIDO');
  expect(a.query).not.toHaveBeenCalled();expect(statusErroOperacao('OPERACAO_PERIODO_INVALIDO')).toBe(400);
  // 404: a tela mostra que a aba ainda não está ligada.
  await expect(ambiente({tabela:false}).servico.painel(pessoa,new URLSearchParams('periodo=30d'))).rejects.toThrow('RESULTADOS_TABELA_AUSENTE');expect(statusErroOperacao('RESULTADOS_TABELA_AUSENTE')).toBe(404);
 });
 it('fica fora do acesso delegado',()=>{expect(leituraDelegadaPermitida('GET','/resultados')).toBe(false);});
 it('toda aba do menu abre pelo endereço',()=>{
  const runtime=readFileSync('scripts/atendimento/operacao-runtime.ts','utf8'),menu=readFileSync('apps/atendimento-chat-consulta/ChatOperacao.tsx','utf8').match(/^const menu=\[(.+)$/m)?.[1]??'';
  const paginas=runtime.match(/\^\\\/operacao\\\/\(([a-z|]+)\)/)?.[1].split('|')??[],abas=[...menu.matchAll(/\['([a-z]+)','/g)].map(m=>m[1]);
  expect(abas).toContain('resultados');expect(abas.filter(a=>!paginas.includes(a))).toEqual([]);
 });
});
