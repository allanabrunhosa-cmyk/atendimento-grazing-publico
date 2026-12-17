// @vitest-environment jsdom
import React from 'react';
import {afterEach,expect,it} from 'vitest';
import {cleanup,render,screen} from '@testing-library/react';
import AvisoFalhaIA from '../../apps/atendimento-chat-consulta/AvisoFalhaIA';

// Aviso fictício, escrito para o teste.
afterEach(cleanup);
it('diz desde quando, quantas falharam, o motivo e o que fazer',()=>{
 render(<AvisoFalhaIA falha={{motivo:'chave_recusada',provedor:'anthropic',falhas:44,desde:'2026-12-04T21:22:00.000Z',ultimaEm:'2026-12-05T12:46:00.000Z',statusHttp:401}}/>);
 const aviso=screen.getByRole('alert');
 expect(aviso.className).toContain('aviso-falha-ia');
 expect(aviso.textContent).toContain('A Donatella não está conseguindo responder desde');
 expect(aviso.textContent).toContain('As últimas 44 chamadas à IA falharam (erro 401): a Anthropic recusou a chave da API.');
 expect(aviso.textContent).toContain('Troque a chave no servidor.');
 expect(aviso.textContent).toContain('vão para Dúvidas');
});
it('status 200 não aparece como erro',()=>{
 render(<AvisoFalhaIA falha={{motivo:'recusa_seguranca',provedor:'anthropic',falhas:3,desde:'2026-12-04T21:22:00.000Z',ultimaEm:'2026-12-04T21:23:00.000Z',statusHttp:200}}/>);
 const aviso=screen.getByRole('alert');
 expect(aviso.textContent).toContain('As últimas 3 chamadas à IA falharam: a Anthropic se recusou a responder por segurança.');
 expect(aviso.textContent).not.toContain('erro 200');
});
it('sem falha, não mostra nada',()=>{
 const {container}=render(<><AvisoFalhaIA falha={null}/><AvisoFalhaIA falha={undefined}/></>);
 expect(container.textContent).toBe('');
 expect(screen.queryByRole('alert')).toBeNull();
});
