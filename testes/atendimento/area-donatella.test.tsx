// @vitest-environment jsdom
import React from 'react';
import {afterEach,describe,expect,it,vi} from 'vitest';
import {cleanup,fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import ConhecimentoArea from '../../apps/atendimento-chat-consulta/ConhecimentoArea';
import DuvidasArea from '../../apps/atendimento-chat-consulta/DuvidasArea';
import AreaDonatella from '../../apps/atendimento-chat-consulta/AreaDonatella';
import {bloqueioAprovacao,categoriaDaDuvida,dataCitada,esperaResposta,etiquetaSkill,grupoDuvida,propostaDaEquipe,guardadoDaDuvida,numerosDuvidas7d,parecidoNoConhecimento,perguntaLimpa,preferidoPelaSkill,respostaLimpa,resumoSkill,rotuloMotivo,situacaoConhecimento,skillDeEscalacao,temDadosPessoais,temaDaDuvida,validadeSugerida} from '../../apps/atendimento-chat-consulta/area-donatella-dados';
import {possuiDadosPessoais,type CasoDuvida} from '../../src/lib/atendimento/duvidas-aprendizagem';
import {criarClienteOperacao,type CasoDuvidaPainel,type PermissaoOperacao,type SessaoOperacao,type SkillOperacao} from '../../apps/atendimento-chat-consulta/operacao-api';
import type {VersaoConhecimento} from '../../src/lib/atendimento/duvidas-aprendizagem';

const json=(d:unknown,status=200)=>new Response(JSON.stringify(d),{status,headers:{'Content-Type':'application/json'}});
const agora=Date.parse('2026-12-02T12:00:00.000Z');
const versao=(v:Partial<VersaoConhecimento>={}):VersaoConhecimento=>({versao:1,estado:'aprovado',pergunta:'Pergunta fictícia',resposta:'Resposta fictícia',categoria:'procedimento',escopo:'oficial',condicoes:'',vigenteDe:'2026-11-01T00:00:00.000Z',vigenteAte:'2027-11-01T00:00:00.000Z',autorId:'autor',criadaEm:'2026-11-01T00:00:00.000Z',fonteCasoId:'painel:manual',conflitos:[],minimizacaoRevisada:true,responsavelId:'responsavel',...v});
const skill=(s:Partial<SkillOperacao>={}):SkillOperacao=>({id:'skill',nome:'Skill fictícia',finalidade:'Fazer algo fictício.',escopo:['procedimento'],habilitada:true,ferramentas:['consultar_conhecimento'],versao:1,responsavelId:'responsavel',...s});
// O critério de dados pessoais do servidor é comparado com o da tela.
vi.mock('server-only',()=>({}));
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

const caso=(c:Partial<CasoDuvida>={}):CasoDuvida=>({id:'caso-1',codigo:'#DNT-FICT01',empresaId:'empresa',conversaId:'conversa-1',versaoConversa:1,mensagemOrigemId:'msg-1',pergunta:'Olá bom dia Tem encomenda para o dia 31/12',contextoFactual:'Tema: procedimento. Motivo: PROVEDOR_SOLICITOU_APOIO.',dadosNecessarios:'Resposta humana conferida.',fontes:[],motivo:'fonte_insuficiente',equipeId:'equipe',prioridade:'normal',expiraEm:new Date(Date.now()+86400000).toISOString(),dedupe:'d',revisao:2,criadaEm:new Date(Date.now()-10*60000).toISOString(),revisaoRegras:1,estado:'aguardando',lembretes:{lembreteEm:'',escalarEm:'',lembretePreparado:false,escalacaoPreparada:false},envio:{estado:'nao_enfileirado'},...c});

describe('dúvidas: o que a tela decide sozinha',()=>{
 it('limpa a pergunta e a resposta que ficam guardadas',()=>{
  expect(perguntaLimpa('Olá bom dia Tem encomenda para o dia 31/12')).toBe('Tem encomenda para o dia 31/12?');
  expect(perguntaLimpa('Olá bom dia Tem encomenda para o dia 31/12\nSomos 12 pessoas\nVocês entregam em Moema?')).toBe('Tem encomenda para o dia 31/12. Somos 12 pessoas. Vocês entregam em Moema?');
  expect(perguntaLimpa('oi, tudo bem? vocês entregam em Osasco?')).toBe('Vocês entregam em Osasco?');
  expect(perguntaLimpa('Bom dia')).toBe('Bom dia?');
  expect(respostaLimpa('Olá! No dia 31/12 entregamos até 14h.')).toBe('No dia 31/12 entregamos até 14h.');
  expect(respostaLimpa('Oi Carla! Entregamos sim.')).toBe('Oi Carla! Entregamos sim.');
 });
 it('assunto vem do tema gravado no caso, com a mesma regra do WhatsApp',()=>{
  expect(temaDaDuvida(caso())).toBe('procedimento');
  expect(categoriaDaDuvida('produto')).toBe('produto');
  expect(categoriaDaDuvida('alergia')).toBe('seguranca_alimentar');
  expect(categoriaDaDuvida('frete')).toBe('procedimento');
 });
 it('pergunta com data vale até o fim daquele dia; as outras, 6 meses',()=>{
  const agora=new Date(2026,11,3,10).getTime();
  expect(dataCitada('encomenda para o dia 31/12',agora)).toEqual(new Date(2026,11,31));
  expect(dataCitada('e no dia 02/01?',agora)).toEqual(new Date(2027,0,2));
  expect(dataCitada('dia 31/02',agora)).toBeNull();
  expect(validadeSugerida('encomenda para o dia 31/12',agora).ate).toEqual(new Date(2027,0,1));
  const padrao=validadeSugerida('Vocês aceitam vale-refeição?',agora);
  expect(padrao.data).toBeNull();expect(Math.round((padrao.ate.getTime()-agora)/86400000)).toBe(183);
 });
 it('dados pessoais seguem o mesmo critério do servidor',()=>{
  for(const t of ['Ligue no (11) 98888-7777','escreva para pessoa@exemplo.invalid','CPF 123.456.789-09','Entregamos até 14h no dia 31/12','Rua Fictícia, 973, CEP 04548-004'])expect(temDadosPessoais(t)).toBe(possuiDadosPessoais(t));
 });
 it('separa esperando, respondida e antiga; acha o que já foi guardado e o parecido',()=>{
  const agora=Date.now();
  expect(grupoDuvida(caso(),agora)).toBe('esperando');
  expect(grupoDuvida(caso({criadaEm:new Date(agora-2*86400000).toISOString()}),agora)).toBe('antiga');
  expect(grupoDuvida(caso({resposta:{texto:'x',autorId:'a',recebidaEm:new Date().toISOString(),eventoId:'e',revisao:1}}),agora)).toBe('respondida');
  expect(grupoDuvida(caso({estado:'encerrada'}),agora)).toBe('fechada');
  expect(esperaResposta(caso(),agora,new Set(['conversa-1']))).toBe(true);
  expect(esperaResposta(caso(),agora,new Set(['outra']))).toBe(false);
  expect(esperaResposta(caso(),agora,null)).toBe(true);
  expect(esperaResposta(caso({criadaEm:new Date(agora-2*86400000).toISOString()}),agora,new Set(['conversa-1']))).toBe(false);
  const equipe={texto:'Entregamos até as 16h no dia 24/12.',autorNome:'Ana Exemplo',em:new Date(agora).toISOString()};
  expect(propostaDaEquipe({...caso(),respostaEquipe:equipe},agora,new Set(['outra']))).toBe(true);
  expect(propostaDaEquipe({...caso({criadaEm:new Date(agora-2*86400000).toISOString()}),respostaEquipe:equipe},agora,new Set(['conversa-1']))).toBe(true);
  expect(propostaDaEquipe({...caso(),respostaEquipe:equipe},agora,new Set(['conversa-1']))).toBe(false);
  expect(propostaDaEquipe(caso(),agora,new Set(['outra']))).toBe(false);
  expect(propostaDaEquipe({...caso({estado:'encerrada'}),respostaEquipe:equipe},agora,null)).toBe(false);
  const guardado={id:'k1',empresaId:'empresa',fingerprint:'f',revisao:2,versoes:[versao({fonteCasoId:'caso-1'})]};
  expect(guardadoDaDuvida(caso(),[guardado])?.id).toBe('k1');
  expect(guardadoDaDuvida(caso({id:'outro'}),[{...guardado,versoes:[versao({motivoRevisao:'Atualizado pela dúvida #DNT-FICT01.'})]}])?.id).toBe('k1');
  const base=[{id:'k2',empresaId:'empresa',fingerprint:'g',revisao:1,versoes:[versao({pergunta:'Vocês entregam no dia 31/12?',vigenteDe:'2026-01-01T00:00:00.000Z',vigenteAte:'2099-01-01T00:00:00.000Z'})]}];
  expect(parecidoNoConhecimento('Entregam no dia 31/12?',base,agora)?.c.id).toBe('k2');
  expect(parecidoNoConhecimento('Aceitam vale-refeição?',base,agora)).toBeNull();
  const resposta=(dias:number)=>({texto:'x',autorId:'a',recebidaEm:new Date(agora-dias*86400000).toISOString(),eventoId:'e',revisao:1});
  expect(numerosDuvidas7d([caso({resposta:resposta(1)}),caso({id:'c2',codigo:'#DNT-FICT02',resposta:resposta(2)}),caso({id:'c3',resposta:resposta(9)}),caso({id:'c4'})],[guardado],agora)).toEqual({respondidas:2,guardadas:1});
 });
});

function fixtureDuvidas(casos:CasoDuvida[],permissoes:PermissaoOperacao[]=['consultar','duvidas.visualizar','duvidas.adicionar','duvidas.editar','conhecimento.visualizar','conhecimento.adicionar','conhecimento.editar'],esperam:string[]=['conversa-1']){
 const enviados:{caminho:string;corpo:Record<string,unknown>}[]=[];
 const buscar=vi.fn<typeof fetch>(async(u,o)=>{const p=new URL(String(u),'https://ensaio.invalid').pathname.replace('/api/atendimento/operacao','');
  if(p==='/sessao')return json({usuario:{id:'ficticio',nome:'Pessoa fictícia',perfilId:'ficticio',permissoes},csrf:'csrf-ficticio',modo:'homologacao',escritasReais:false});
  if(p==='/duvidas')return json({casos});
  if(p==='/chamados')return json({chamados:[],duvidas:esperam.map(c=>({id:'d-'+c,conversaId:c,nome:'Cliente fictícia',resumo:'Faltou informação',criadaEm:new Date().toISOString(),equipeEm:new Date(Date.now()+600000).toISOString(),estado:'enviada'}))});
  const corpo=o?.body?JSON.parse(String(o.body)) as Record<string,unknown>:{};
  if(p==='/duvidas/responder'){enviados.push({caminho:p,corpo});return json({caso:{},resultado:'reservada'});}
  if(p==='/conhecimento/sugerir'){enviados.push({caminho:p,corpo});return json({id:'novo',empresaId:'empresa',fingerprint:'f',revisao:1,versoes:[versao({estado:'pendente'})]});}
  if(p==='/conhecimento/revisar'||p==='/duvidas/encerrar'){enviados.push({caminho:p,corpo});return json({gravado:true});}
  throw Error('Endpoint de ensaio inexistente: '+p);
 });
 const cliente=criarClienteOperacao(buscar,'ensaio'),avisar=vi.fn(),falhar=vi.fn(),aoMudar=vi.fn();
 return {enviados,avisar,falhar,aoMudar,async abrir(){const sessao=await cliente.sessao() as SessaoOperacao;render(<DuvidasArea cliente={cliente} sessao={sessao} falhar={falhar} avisar={avisar} conhecimento={[]} aoMudar={aoMudar}/>);}};
}

describe('aba Dúvidas',()=>{
 it('a resposta da equipe vem preenchida e vira conhecimento em um clique, sem nada para o cliente',async()=>{
  const agora=Date.now(),equipe={texto:'Olá! Seria importante deixar tudo na geladeira, menos o pão de queijo.',autorNome:'Ana Exemplo',em:new Date(agora-3600000).toISOString()};
  const casos=[{...caso({id:'caso-2',codigo:'#DNT-FICT02',conversaId:'conversa-2',pergunta:'Preciso manter algo na geladeira até servir?'}),respostaEquipe:equipe},{...caso({id:'caso-3',codigo:'#DNT-FICT03',conversaId:'conversa-3',pergunta:'Vocês fazem catering?',criadaEm:new Date(agora-3*86400000).toISOString()}),respostaEquipe:{...equipe,texto:'Não fazemos catering: os produtos vão montados, prontos para servir.'}}] as CasoDuvidaPainel[];
  const f=fixtureDuvidas(casos);await f.abrir();
  const secao=await screen.findByRole('region',{name:'A equipe já respondeu'});
  expect(within(secao).getByRole('heading').textContent).toBe('A equipe já respondeu · 2');
  expect(screen.queryByText(/Mais antigas/)).toBeNull();
  expect(within(screen.getByRole('region',{name:'Esperando você'})).getByRole('heading').textContent).toBe('Esperando você · 0');
  expect(within(secao).getAllByText('Equipe respondeu',{selector:'.donatella-situacao'})).toHaveLength(2);
  fireEvent.click(within(secao).getByRole('button',{name:/geladeira/}));
  expect((screen.getByLabelText('Sua resposta') as HTMLTextAreaElement).value).toBe('Seria importante deixar tudo na geladeira, menos o pão de queijo.');
  expect(screen.getByText(/^Preenchido com o que Ana respondeu na conversa/)).toBeTruthy();
  expect(screen.getByText('A equipe já respondeu o cliente na conversa. Guardar aqui só ensina a Donatella: o cliente não recebe nada por esta tela.')).toBeTruthy();
  expect(screen.queryByRole('switch',{name:/Guardar no conhecimento dela/})).toBeNull();
  fireEvent.click(screen.getByRole('button',{name:'Guardar para os próximos'}));
  await waitFor(()=>expect(screen.getByText('Ela já sabe responder isso para os próximos.')).toBeTruthy());
  expect(f.enviados.map(e=>e.caminho)).toEqual(['/duvidas/responder','/conhecimento/sugerir','/conhecimento/revisar']);
  expect(f.enviados[0].corpo).toMatchObject({casoId:'caso-2',texto:'Seria importante deixar tudo na geladeira, menos o pão de queijo.'});
  expect(f.enviados[1].corpo).toMatchObject({casoId:'caso-2',resposta:'Seria importante deixar tudo na geladeira, menos o pão de queijo.',escopo:'oficial'});
 });
 it('a resposta da equipe não é proposta quando a Donatella ainda segura o cliente',async()=>{
  const f=fixtureDuvidas([{...caso(),respostaEquipe:{texto:'Entregamos até as 16h no dia 31/12.',autorNome:null,em:new Date().toISOString()}} as CasoDuvidaPainel]);await f.abrir();
  const esperando=await screen.findByRole('region',{name:'Esperando você'});
  expect(screen.queryByRole('region',{name:'A equipe já respondeu'})).toBeNull();
  fireEvent.click(within(esperando).getByRole('button',{name:/31\/12/}));
  expect((screen.getByLabelText('Sua resposta') as HTMLTextAreaElement).value).toBe('');
 });
 it('o que já está com a equipe sai de "Esperando você" e fica em "Com a equipe", para ensinar',async()=>{
  const f=fixtureDuvidas([caso(),caso({id:'caso-2',codigo:'#DNT-FICT02',conversaId:'conversa-2',pergunta:'Vocês fazem tábua sem glúten?'})]);await f.abrir();
  const esperando=await screen.findByRole('region',{name:'Esperando você'});
  expect(within(esperando).getByRole('heading').textContent).toBe('Esperando você · 1');
  expect(within(esperando).getByRole('button',{name:/31\/12/})).toBeTruthy();
  expect(within(esperando).queryByRole('button',{name:/glúten/})).toBeNull();
  const equipe=screen.getByText('Com a equipe · 1').closest('details')!;
  expect(within(equipe).getByText('A equipe já está na conversa com o cliente. Responda só se quiser ensinar a Donatella.')).toBeTruthy();
  fireEvent.click(within(equipe).getByRole('button',{name:/glúten/}));
  expect(within(equipe).getByText('Com a equipe',{selector:'.donatella-situacao'})).toBeTruthy();
  expect(within(equipe).getByLabelText('Sua resposta')).toBeTruthy();
 });
 it('responde e guarda em um clique: para todos, assunto pelo tema e validade até o dia citado',async()=>{
  const c=caso(),f=fixtureDuvidas([c]);await f.abrir();
  const esperando=await screen.findByRole('region',{name:'Esperando você'});
  fireEvent.click(within(esperando).getByRole('button',{name:/31\/12/}));
  fireEvent.change(screen.getByLabelText('Sua resposta'),{target:{value:'Olá! No dia 31/12 entregamos das 8h às 14h.'}});
  expect(screen.queryByLabelText('Resposta que ela vai usar')).toBeNull();
  fireEvent.click(screen.getByRole('button',{name:'Responder e guardar'}));
  await waitFor(()=>expect(screen.getByText('A Donatella vai responder o cliente com a sua informação. Ela já sabe responder isso para os próximos.')).toBeTruthy());
  const ate=validadeSugerida(c.pergunta,Date.now()).ate.toISOString();
  expect(f.enviados.map(e=>e.caminho)).toEqual(['/duvidas/responder','/conhecimento/sugerir','/conhecimento/revisar']);
  expect(f.enviados[0].corpo).toMatchObject({casoId:'caso-1',revisao:2,texto:'Olá! No dia 31/12 entregamos das 8h às 14h.'});
  expect(f.enviados[1].corpo).toMatchObject({casoId:'caso-1',pergunta:'Tem encomenda para o dia 31/12?',resposta:'No dia 31/12 entregamos das 8h às 14h.',categoria:'procedimento',escopo:'oficial',condicoes:'',conflitos:[],vigenteAte:ate,responsavelId:'ficticio'});
  expect(f.enviados[2].corpo).toEqual({id:'novo',revisao:1,decisao:'aprovar',motivo:'Aprovado ao responder a dúvida #DNT-FICT01 no painel.',minimizacaoRevisada:true,conflitosResolvidos:true});
  expect(f.aoMudar).toHaveBeenCalled();
 });
 it('desligar "guardar" responde só este cliente, sem tocar no conhecimento',async()=>{
  const f=fixtureDuvidas([caso()]);await f.abrir();
  fireEvent.click(await screen.findByRole('button',{name:/31\/12/}));
  fireEvent.change(screen.getByLabelText('Sua resposta'),{target:{value:'Para você, Carla, seguramos o horário das 10h.'}});
  fireEvent.click(screen.getByRole('switch',{name:/Guardar no conhecimento dela/}));
  expect(screen.queryByLabelText('Pergunta')).toBeNull();
  fireEvent.click(screen.getByRole('button',{name:'Responder'}));
  await waitFor(()=>expect(screen.getByText('A Donatella vai responder o cliente com a sua informação.')).toBeTruthy());
  expect(f.enviados.map(e=>e.caminho)).toEqual(['/duvidas/responder']);
 });
 it('não deixa guardar telefone, e-mail ou CPF e explica por quê',async()=>{
  const f=fixtureDuvidas([caso()]);await f.abrir();
  fireEvent.click(await screen.findByRole('button',{name:/31\/12/}));
  fireEvent.change(screen.getByLabelText('Sua resposta'),{target:{value:'Chame no (11) 98888-7777 que a equipe confirma.'}});
  expect(screen.getByText(/Tire telefone, e-mail ou CPF/)).toBeTruthy();
  expect(screen.getByRole('button',{name:'Responder e guardar'})).toHaveProperty('disabled',true);
 });
 it('sem permissão de aprovar, o que ela vai aprender fica para revisar',async()=>{
  const f=fixtureDuvidas([caso()],['consultar','duvidas.visualizar','duvidas.adicionar','conhecimento.visualizar','conhecimento.adicionar']);await f.abrir();
  fireEvent.click(await screen.findByRole('button',{name:/31\/12/}));
  expect(screen.queryByRole('button',{name:'Não precisa de resposta'})).toBeNull();
  fireEvent.change(screen.getByLabelText('Sua resposta'),{target:{value:'No dia 31/12 entregamos das 8h às 14h.'}});
  fireEvent.click(screen.getByRole('button',{name:'Responder e guardar'}));
  await waitFor(()=>expect(screen.getByText('A Donatella vai responder o cliente com a sua informação. O que ela vai aprender ficou em “Para revisar” até alguém aprovar.')).toBeTruthy());
  expect(f.enviados.map(e=>e.caminho)).toEqual(['/duvidas/responder','/conhecimento/sugerir']);
 });
 it('respondida sem guardar e antiga ficam separadas e só oferecem guardar',async()=>{
  const respondida=caso({id:'caso-2',codigo:'#DNT-FICT02',pergunta:'Vocês emitem nota fiscal?',estado:'revisao',resposta:{texto:'Emitimos, sim, junto com o pedido.',autorId:'ficticio',recebidaEm:new Date().toISOString(),eventoId:'e',revisao:1}});
  const antiga=caso({id:'caso-3',codigo:'#DNT-FICT03',pergunta:'Aceitam vale-refeição?',criadaEm:new Date(Date.now()-3*86400000).toISOString()});
  const f=fixtureDuvidas([respondida,antiga],undefined,[]);await f.abrir();
  expect(await screen.findByText('Nenhuma dúvida esperando agora.')).toBeTruthy();
  expect(screen.getByText('Respondidas · 1')).toBeTruthy();expect(screen.getByText('Mais antigas · 1')).toBeTruthy();
  fireEvent.click(screen.getByRole('button',{name:/nota fiscal/}));
  expect(screen.queryByLabelText('Sua resposta')).toBeNull();
  fireEvent.change(screen.getByLabelText('O que ela fica sabendo'),{target:{value:'Emitimos nota fiscal de todos os pedidos; o documento é informado na finalização.'}});
  fireEvent.click(screen.getByRole('button',{name:'Guardar para os próximos'}));
  await waitFor(()=>expect(screen.getByText('Ela já sabe responder isso para os próximos.')).toBeTruthy());
  expect(f.enviados.map(e=>e.caminho)).toEqual(['/conhecimento/sugerir','/conhecimento/revisar']);
  expect(f.enviados[0].corpo).toMatchObject({pergunta:'Vocês emitem nota fiscal?',resposta:'Emitimos nota fiscal de todos os pedidos; o documento é informado na finalização.'});
 });
});

describe('Visão geral da Donatella',()=>{
 it('avisa as respostas da equipe para guardar e não conta como dúvida esperando',async()=>{
  const equipe={texto:'Seria importante deixar tudo na geladeira, menos o pão de queijo.',autorNome:'Ana Exemplo',em:new Date().toISOString()};
  const casos=[{...caso({id:'caso-2',codigo:'#DNT-FICT02',conversaId:'conversa-2'}),respostaEquipe:equipe},caso({id:'caso-3',codigo:'#DNT-FICT03',conversaId:'conversa-3'})];
  const buscar=vi.fn<typeof fetch>(async u=>{const p=new URL(String(u),'https://ensaio.invalid').pathname.replace('/api/atendimento/operacao','');
   if(p==='/sessao')return json({usuario:{id:'ficticio',nome:'Pessoa fictícia',perfilId:'ficticio',permissoes:['consultar','duvidas.visualizar']},csrf:'csrf-ficticio',modo:'homologacao',escritasReais:false});
   if(p==='/duvidas')return json({casos});
   if(p==='/chamados')return json({chamados:[],duvidas:[]});
   return json({erro:'NAO_ENCONTRADO'},404);
  });
  const cliente=criarClienteOperacao(buscar,'ensaio'),sessao=await cliente.sessao() as SessaoOperacao;
  render(<AreaDonatella cliente={cliente} sessao={sessao} falhar={vi.fn()} avisar={vi.fn()} aba="visao" mudarAba={vi.fn()} detalhe={null} abrirDetalhe={vi.fn()}/>);
  expect(await screen.findByText('1 resposta da equipe para guardar no conhecimento')).toBeTruthy();
  expect(screen.queryByText(/esperando sua resposta/)).toBeNull();
 });
});

