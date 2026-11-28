import {describe,it,expect} from 'vitest';
import {interpretarMensagemEntradaOperacao} from '../../src/lib/atendimento/operacao-mensagem-entrada';
import {mensagemSemConteudoMetaOperacao,SQL_MENSAGEM_SEM_CONTEUDO_META} from '../../src/lib/atendimento/operacao-mensagem-recebida';
const vazia=(m:Record<string,unknown>)=>mensagemSemConteudoMetaOperacao(interpretarMensagemEntradaOperacao(m).metadados);
describe('Mensagem que a Meta entrega sem conteúdo',()=>{
 it('reconhece somente o invólucro 131051 sem tipo',()=>{
  expect(vazia({type:'unsupported',unsupported:{type:'unknown',raw_type:'unknown'},errors:[{code:131051}]})).toBe(true);
  expect(vazia({type:'unsupported',errors:[{code:'131051'}]})).toBe(true);
 });
 it.each([
  ['texto',{type:'text',text:{body:'Texto fictício'}}],
  ['álbum',{type:'unsupported',unsupported:{type:'album'},errors:[{code:131051}]}],
  ['outro erro da Meta',{type:'unsupported',errors:[{code:131060}]}],
  ['reação',{type:'reaction',reaction:{message_id:'wamid.FICTICIO',emoji:'👍'}}],
  ['contato compartilhado',{type:'contacts',contacts:[]}],
  ['tipo novo desconhecido',{type:'poll'}],
 ])('%s continua mensagem comum',(_nome,item)=>{expect(vazia(item as Record<string,unknown>)).toBe(false);});
 it('o filtro SQL usa o mesmo critério gravado na mensagem',()=>{expect(SQL_MENSAGEM_SEM_CONTEUDO_META).toContain("'meta_nao_suportada'");});
});
