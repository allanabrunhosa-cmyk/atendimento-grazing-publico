import {describe,expect,it} from 'vitest';
import {escritaPainelDonatellaPermitida} from '../../src/lib/atendimento/operacao-chat-minimo';
import {caminhoPermissaoHub,criarClienteOperacao,ErroOperacao,mensagemErroOperacao} from '../../apps/atendimento-chat-consulta/operacao-api';

const json=(status:number,corpo:unknown)=>new Response(JSON.stringify(corpo),{status,headers:{'Content-Type':'application/json'}});

describe('recusa explicada no painel',()=>{
 it('os cartões de Agente & IA conseguem gravar no modo painel',()=>{
  for(const rota of ['/agente/chamados/configurar','/agente/duvidas-consultor/configurar'])expect(escritaPainelDonatellaPermitida(rota,{})).toBe(true);
  // Follow-up automático segue desligado pelo servidor.
  expect(escritaPainelDonatellaPermitida('/agente/followup/configurar',{})).toBe(false);
 });
 it('traduz a permissão que faltou para o caminho da matriz do HUB',()=>{
  expect(caminhoPermissaoHub('ia.editar')).toBe('Atendimento › Agente e inteligência artificial › Editar');
  expect(caminhoPermissaoHub('automacoes.editar')).toBe('Atendimento › Notificações de pedidos › Editar');
  expect(caminhoPermissaoHub('inexistente')).toBe('');
  expect(mensagemErroOperacao(new ErroOperacao('PERMISSAO',403,'ia.editar'))).toContain('falta marcar: Atendimento › Agente e inteligência artificial › Editar');
  expect(mensagemErroOperacao(new ErroOperacao('PERMISSAO',403))).toBe('Sua conta não tem permissão para esta ação.');
 });
 it('separa falta de permissão de função desligada no servidor',async()=>{
  const cliente=(resposta:()=>Response)=>criarClienteOperacao((async(u:RequestInfo|URL)=>String(u).endsWith('/sessao')?json(200,{usuario:{id:'u',nome:'Pessoa',perfilId:'p',permissoes:['consultar']},csrfToken:'t',modo:'operacao',escritasReais:true}):resposta()) as typeof fetch,'operacao');
  const negado=await cliente(()=>json(403,{erro:'OPERACAO_ACESSO_NEGADO',referencia:'r',permissao:'ia.editar'})).chamadosConfig().catch(e=>e);
  expect(negado).toBeInstanceOf(ErroOperacao);expect(negado.codigo).toBe('PERMISSAO');expect(negado.permissao).toBe('ia.editar');
  const desligado=await cliente(()=>json(403,{erro:'CHAT_ESCRITA_FORA_ESCOPO_RECUSADA'})).chamadosConfig().catch(e=>e);
  expect(desligado.codigo).toBe('DESLIGADO');expect(mensagemErroOperacao(desligado)).toContain('desligada no servidor');
 });
});
