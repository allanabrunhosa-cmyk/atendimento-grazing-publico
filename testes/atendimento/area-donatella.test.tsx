// @vitest-environment jsdom
import React from 'react';
import {afterEach,describe,expect,it,vi} from 'vitest';
import {cleanup,fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import ConhecimentoArea from '../../apps/atendimento-chat-consulta/ConhecimentoArea';
import {bloqueioAprovacao,etiquetaSkill,preferidoPelaSkill,resumoSkill,rotuloMotivo,situacaoConhecimento,skillDeEscalacao} from '../../apps/atendimento-chat-consulta/area-donatella-dados';
import {criarClienteOperacao,type PermissaoOperacao,type SessaoOperacao,type SkillOperacao} from '../../apps/atendimento-chat-consulta/operacao-api';
import type {VersaoConhecimento} from '../../src/lib/atendimento/duvidas-aprendizagem';

const json=(d:unknown,status=200)=>new Response(JSON.stringify(d),{status,headers:{'Content-Type':'application/json'}});
const agora=Date.parse('2026-12-02T12:00:00.000Z');
const versao=(v:Partial<VersaoConhecimento>={}):VersaoConhecimento=>({versao:1,estado:'aprovado',pergunta:'Pergunta fictícia',resposta:'Resposta fictícia',categoria:'procedimento',escopo:'oficial',condicoes:'',vigenteDe:'2026-11-01T00:00:00.000Z',vigenteAte:'2027-11-01T00:00:00.000Z',autorId:'autor',criadaEm:'2026-11-01T00:00:00.000Z',fonteCasoId:'painel:manual',conflitos:[],minimizacaoRevisada:true,responsavelId:'responsavel',...v});
const skill=(s:Partial<SkillOperacao>={}):SkillOperacao=>({id:'skill',nome:'Skill fictícia',finalidade:'Fazer algo fictício.',escopo:['procedimento'],habilitada:true,ferramentas:['consultar_conhecimento'],versao:1,responsavelId:'responsavel',...s});
afterEach(()=>{cleanup();});

describe('apresentação da área Donatella',()=>{
 it('situação do conhecimento segue estado e vigência do servidor',()=>{
  expect(situacaoConhecimento(versao(),agora)).toBe('em_uso');
  expect(situacaoConhecimento(versao({estado:'pendente'}),agora)).toBe('revisar');
  expect(situacaoConhecimento(versao({vigenteAte:'2026-12-01T00:00:00.000Z'}),agora)).toBe('vencido');
  expect(situacaoConhecimento(versao({vigenteDe:'2026-12-03T00:00:00.000Z'}),agora)).toBe('futuro');
  expect(situacaoConhecimento(versao({estado:'expirado'}),agora)).toBe('arquivado');
  expect(situacaoConhecimento(versao({estado:'rejeitado'}),agora)).toBe('recusado');
 });
 it('preferência da skill usa o mesmo critério do servidor: assunto no texto ou na categoria',()=>{
  expect(preferidoPelaSkill(skill({escopo:['produto']}),versao({categoria:'produto'}))).toBe(true);
  expect(preferidoPelaSkill(skill({escopo:['frete']}),versao({resposta:'O frete fictício é calculado no site.'}))).toBe(true);
  expect(preferidoPelaSkill(skill({escopo:['agenda']}),versao())).toBe(false);
 });
 it('explica por que o servidor recusaria a aprovação',()=>{
  expect(bloqueioAprovacao(versao({estado:'pendente'}),agora)).toBe('');
  expect(bloqueioAprovacao(versao({categoria:'comercial_mutavel'}),agora)).toMatch(/catálogo/);
  expect(bloqueioAprovacao(versao({categoria:'seguranca_alimentar',escopo:'cliente'}),agora)).toMatch(/fonte oficial/);
  expect(bloqueioAprovacao(versao({vigenteAte:'2026-12-01T00:00:00.000Z'}),agora)).toMatch(/vigência/);
 });
 it('agrupa e resume skills em português',()=>{
  expect(skillDeEscalacao(skill({ferramentas:['solicitar_apoio']}))).toBe(true);
  expect(etiquetaSkill(skill({escopo:['produto','preco']}))).toBe('Venda');
  expect(etiquetaSkill(skill({escopo:['pedido']}))).toBe('Pós-venda');
  expect(etiquetaSkill(skill({ferramentas:['delivery_conditions'],escopo:['procedimento']}))).toBe('Entrega');
  expect(resumoSkill('Primeira frase curta. Segunda frase longa.')).toBe('Primeira frase curta.');
  expect(rotuloMotivo('PEDIDO_CORPORATIVO')).toBe('Pedido corporativo');
  expect(rotuloMotivo('MOTIVO_NOVO_FICTICIO')).toBe('Motivo novo ficticio');
 });
});

function fixture(candidatos:unknown[],permissoes:PermissaoOperacao[]=['consultar','conhecimento.visualizar','conhecimento.editar']){
 const enviados:{caminho:string;corpo:Record<string,unknown>}[]=[];
 const buscar=vi.fn<typeof fetch>(async(u,o)=>{const p=new URL(String(u),'https://ensaio.invalid').pathname.replace('/api/atendimento/operacao','');
  if(p==='/sessao')return json({usuario:{id:'ficticio',nome:'Pessoa fictícia',perfilId:'ficticio',permissoes},csrf:'csrf-ficticio',modo:'homologacao',escritasReais:false});
  if(p==='/conhecimento')return json({candidatos});
  if(p==='/conhecimento/revisar'){enviados.push({caminho:p,corpo:JSON.parse(String(o?.body))});return json({gravado:true});}
  throw Error('Endpoint de ensaio inexistente: '+p);
 });
 const cliente=criarClienteOperacao(buscar,'ensaio'),avisar=vi.fn(),falhar=vi.fn(),aoMudar=vi.fn();
 return {enviados,avisar,falhar,aoMudar,async abrir(skills:SkillOperacao[]|null=null){const sessao=await cliente.sessao() as SessaoOperacao;render(<ConhecimentoArea cliente={cliente} sessao={sessao} falhar={falhar} avisar={avisar} skills={skills} aoMudar={aoMudar}/>);}};
}
const candidato=(id:string,v:Partial<VersaoConhecimento>)=>({id,empresaId:'empresa',fingerprint:id,revisao:3,versoes:[versao(v)]});

describe('conhecimento na área Donatella',()=>{
 it('aprova em um clique com as confirmações que o servidor exige',async()=>{
  const f=fixture([candidato('c1',{estado:'pendente',pergunta:'Aceitam Pix fictício?',vigenteAte:'2099-01-01T00:00:00.000Z'})]);await f.abrir();
  const revisar=await screen.findByRole('region',{name:'Para revisar'});
  fireEvent.click(within(revisar).getByRole('button',{name:'Aprovar Aceitam Pix fictício?'}));
  await waitFor(()=>expect(f.avisar).toHaveBeenCalledWith('Aprovado. A Donatella já pode usar este conhecimento.'));
  expect(f.enviados).toEqual([{caminho:'/conhecimento/revisar',corpo:{id:'c1',revisao:3,decisao:'aprovar',motivo:'Aprovado no painel da Donatella.',minimizacaoRevisada:true,conflitosResolvidos:true}}]);
  expect(f.aoMudar).toHaveBeenCalled();
 });
 it('não oferece aprovar o que o servidor recusaria e explica o motivo',async()=>{
  const f=fixture([candidato('c2',{estado:'pendente',pergunta:'Quanto custa a tábua fictícia?',categoria:'comercial_mutavel',vigenteAte:'2099-01-01T00:00:00.000Z'})]);await f.abrir();
  const revisar=await screen.findByRole('region',{name:'Para revisar'});
  expect(within(revisar).queryByRole('button',{name:/^Aprovar/})).toBeNull();
  expect(within(revisar).getByText(/a Donatella lê do catálogo/)).toBeTruthy();
  expect(within(revisar).getByRole('button',{name:'Descartar Quanto custa a tábua fictícia?'})).toBeTruthy();
 });
 it('sem permissão de editar, mostra o que está para revisar sem botões de decisão',async()=>{
  const f=fixture([candidato('c3',{estado:'pendente',pergunta:'Pergunta só para ler',vigenteAte:'2099-01-01T00:00:00.000Z'})],['consultar','conhecimento.visualizar']);await f.abrir();
  const revisar=await screen.findByRole('region',{name:'Para revisar'});
  expect(within(revisar).getByText('Pergunta só para ler')).toBeTruthy();
  expect(within(revisar).queryByRole('button')).toBeNull();
 });
 it('mostra por assunto quantos itens estão em uso e quais skills preferem cada um',async()=>{
  const f=fixture([candidato('c4',{categoria:'produto',pergunta:'Tábua fictícia serve quantos?',vigenteAte:'2099-01-01T00:00:00.000Z'}),candidato('c5',{categoria:'produto',estado:'expirado',pergunta:'Antiga',vigenteAte:'2099-01-01T00:00:00.000Z'})]);
  await f.abrir([skill({nome:'Venda fictícia',escopo:['produto']}),skill({nome:'Desligada',escopo:['produto'],habilitada:false})]);
  const produtos=await screen.findByRole('button',{name:/Produtos e cardápio/});
  expect(within(produtos).getByText('1 em uso')).toBeTruthy();
  expect(within(produtos).getByText('Preferido por: Venda fictícia')).toBeTruthy();
  expect(screen.queryByText('Antiga')).toBeNull();
  fireEvent.click(screen.getByLabelText('Mostrar arquivados e descartados'));
  expect(screen.getByText('Antiga')).toBeTruthy();
 });
});
