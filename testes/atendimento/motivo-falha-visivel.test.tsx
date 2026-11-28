// @vitest-environment jsdom
import {describe,it,expect,afterEach} from 'vitest';
import {render,screen,cleanup} from '@testing-library/react';
import EstadoMensagem,{MotivoFalhaMensagem} from '../../apps/atendimento-chat-consulta/EstadoMensagem';
import {motivoFalhaOperacao} from '../../src/lib/atendimento/operacao-falhas';
import type {MensagemOperacao} from '../../apps/atendimento-chat-consulta/operacao-api';
afterEach(cleanup);
const mensagem=(estado:string,falhaCodigo:string|null=null)=>({id:'m',conversaId:'c',autor:'humano',conteudo:'Texto fictício',tipo:'text',estado,criadaEm:'2026-11-28T12:00:00.000Z',falhaCodigo}) as unknown as MensagemOperacao;
describe('Motivo da recusa escrito na bolha',()=>{
 it('pagamento pendente na Meta aparece como texto, sem depender de hover',()=>{
  render(<><EstadoMensagem mensagem={mensagem('recusado','META_STATUS_131042')}/><MotivoFalhaMensagem mensagem={mensagem('recusado','META_STATUS_131042')}/></>);
  expect(screen.getByText(/problema de cobrança na conta do WhatsApp Business/)).toBeTruthy();
  expect(screen.getByText(/Código Meta: 131042/)).toBeTruthy();
  expect(screen.getByRole('img',{name:/Não enviada\. A Meta acusa problema de cobrança/})).toBeTruthy();
 });
 it('envio sem confirmação explica o risco de duplicidade',()=>{
  const {container}=render(<MotivoFalhaMensagem mensagem={mensagem('incerto')}/>);
  expect(container.querySelector('.mensagem-motivo-falha.envio-incerto')?.textContent).toBe(motivoFalhaOperacao(null,true));
 });
 it.each(['aceito','entregue','lido','pendente','recebido'])('mensagem %s não mostra motivo',estado=>{
  const {container}=render(<MotivoFalhaMensagem mensagem={mensagem(estado)}/>);expect(container.textContent).toBe('');
 });
 it('conta bloqueada tem explicação própria',()=>{expect(motivoFalhaOperacao('META_STATUS_131031')).toContain('bloqueou a conta');});
});
