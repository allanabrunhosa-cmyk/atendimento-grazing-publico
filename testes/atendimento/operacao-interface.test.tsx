// @vitest-environment jsdom
import React from 'react';
import { readFileSync } from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import ChatOperacao from '../../apps/atendimento-chat-consulta/ChatOperacao';
import { criarClienteOperacao, type PermissaoOperacao } from '../../apps/atendimento-chat-consulta/operacao-api';
import { LISTA_CAPACIDADES_ATENDIMENTO } from '../../src/lib/permissoes/atendimento';
const a='11111111-1111-4111-8111-111111111111',b='22222222-2222-4222-8222-222222222222',contato='33333333-3333-4333-8333-333333333333',mensagem='44444444-4444-4444-8444-444444444444';
const em='2026-10-10T14:00:00.000Z';
const estadoWoo={habilitado:false,enviosLiberados:false,regras:3,pendentes:2,enfileiradas:4,canceladas:1,ultimaRecepcao:em};
const estadoBase={modo:'homologacao',enviosReais:false,receptor:'desarmado',fila:{pendentes:0,incertos:0,falhas:0},backup:{ultimoSucessoEm:null,falha:null},agente:{modo:'desligado',modelo:'modelo-fixture',disponivel:false},atualizadoEm:em,importadoEm:em};
const conversa=(id:string,nome:string,escrever=true)=>({id,contatoId:contato,nome,telefone:'000-000',canal:'whatsapp',estado:'humano',responsavelId:null,equipeId:null,tags:[],versao:1,ultimaMensagemEm:em,ficticia:escrever,somenteLeitura:!escrever});
const json=(v:unknown,status=200)=>new Response(JSON.stringify(v),{status,headers:{'content-type':'application/json'}});
const sessaoCom=(permissoes:PermissaoOperacao[])=>json({usuario:{id:'usuario-ficticio',nome:'Pessoa de teste',perfilId:'perfil-ficticio',permissoes},csrf:'csrf-ficticio',modo:'homologacao',escritasReais:false});
function fixture(alterar?:(u:URL,o:RequestInit|undefined)=>Response|Promise<Response>|undefined){
 let versaoAgente=1,modeloAgente='claude-fixture';const recibosAgente=new Map<string,number>();
 const buscar=vi.fn<typeof fetch>(async(entrada,o)=>{const u=new URL(String(entrada),'https://ficticio.invalid'),r=alterar?.(u,o);if(r)return r;const p=u.pathname.replace('/api/atendimento/operacao','');
  if(p==='/sessao')return json({usuario:{id:'usuario-ficticio',nome:'Pessoa de teste',perfilId:'perfil-ficticio',permissoes:LISTA_CAPACIDADES_ATENDIMENTO},csrf:'csrf-ficticio',modo:'homologacao',escritasReais:false});
  if(p==='/status')return json({...estadoBase,woocommerce:estadoWoo});
  if(p==='/conversas')return json({registros:[conversa(a,'Conversa A fictícia'),conversa(b,'Conversa B fictícia')],mais:false,pagina:0});
  if(p==='/historico')return json({registros:[{id:mensagem,conversaId:u.searchParams.get('conversaId'),autor:'cliente',autorId:null,conteudo:'Histórico '+(u.searchParams.get('conversaId')===a?'A':'B'),tipo:'text',estado:'recebido',criadaEm:em,anexoId:contato,citadaId:null}],proxima:null,conversa:conversa(u.searchParams.get('conversaId')!,u.searchParams.get('conversaId')===a?'Conversa A fictícia':'Conversa B fictícia')});
  if(p==='/rascunho')return json(o?.method==='PUT'?{texto:JSON.parse(String(o.body)).texto,versao:1}:{texto:'',versao:0});
  if(p.endsWith('/abertura'))return json({registrada:true});
  if(p.includes('/acao'))return json({gravada:true});if(p==='/mensagens/envio')return json({id:mensagem,estado:'aceito_simulado'});
  if(p==='/configuracao')return json({versao:1,agente:{modo:'desligado',modelo:'modelo-fixture'},horarios:{inicio:'09:00',fim:'18:00',dias:[1,2,3,4,5]},automacoes:false,enviosReais:false});
  if(p==='/agente')return json({modo:'desligado',modelo:modeloAgente,maxTokens:500,equipeApoio:'fixture',limites:{maxChamadas:2,custoPorChamadaCentavos:2,maxCustoCentavos:4,maxDuracaoMs:10000,timeoutChamadaMs:5000},custoCentavosDia:0,autoridadeAutomatica:false,grupoExterno:'indisponivel',versao:versaoAgente,credenciais:{anthropic:true,woo:false,voz:false},enviosReais:false});
  if(p==='/agente/configurar'){const d=JSON.parse(String(o?.body));modeloAgente=d.conteudo.modelo;recibosAgente.set(d.idempotencia,++versaoAgente);return json({versao:versaoAgente});}
  if(p==='/agente/reconciliar'){const d=JSON.parse(String(o?.body)),versao=recibosAgente.get(d.pedido.idempotencia);return json({estado:versao?'confirmada':'nao_registrada',versao:versao??null});}
  if(p==='/automacoes/pedidos')return json({regras:[{tipo:'pedido_pago',ativa:false,modeloId:null,camposVariaveis:[],versao:0,atualizadaEm:null,integra:true},{tipo:'saiu_entrega',ativa:false,modeloId:null,camposVariaveis:[],versao:0,atualizadaEm:null,integra:true}],modelos:[],execucoes:[]});
  if(p==='/agente/followup')return json({configuracao:{habilitado:false,minutos:60,texto:'Mensagem fictícia de acompanhamento'},versao:1,origem:'local'});
  if(p==='/equipe')return json({usuarios:[{id:'usuario-ficticio',nome:'Pessoa de teste'}],equipes:[{id:'equipe-ficticia',nome:'Equipe de teste'}]});
  if(p==='/modelos')return json({registros:[]});if(p==='/duvidas')return json({casos:[]});if(p==='/conhecimento')return json({candidatos:[]});
  if(p==='/contatos')return json({registros:[{id:contato,nome:'Contato fictício',telefone:'000-000',email:null,tags:['Fixture'],hubClienteId:null}],mais:false,pagina:0});
  if(p==='/agente/opcoes')return json({principal:'anthropic',provedores:[{id:'anthropic',nome:'Anthropic',configurado:true,disponivel:true,testado:false,modelos:[{id:'claude-fixture',nome:'Claude de teste',disponivel:true,testado:false}]},{id:'google',nome:'Google',configurado:false,disponivel:false,testado:false,modelos:[]},{id:'openai',nome:'OpenAI',configurado:false,disponivel:false,testado:false,modelos:[]}]});
  if(p==='/agente/skills')return json({conteudo:{skills:[{id:'catalogo',nome:'Catálogo',finalidade:'Consultar produtos disponíveis',escopo:['produto'],habilitada:true,ferramentas:['search_products'],versao:2,responsavelId:'responsavel-ficticio'}]},versao:4,versaoAgente:1});
  if(p==='/agente/tom')return json({conteudo:{nome:'Perfil fictício',persona:'Atender com clareza',formalidade:'equilibrada',conciso:true,emojis:'moderado',termosPreferidos:['Obrigada'],termosProibidos:[],exemplos:['Posso ajudar?']},versao:3,versaoAgente:1});
  throw Error('ENDPOINT_FIXTURE_INEXISTENTE:'+p);
 });return {buscar,cliente:criarClienteOperacao(buscar)};
}
const lista=()=>screen.getByRole('region',{name:'Lista de conversas'});
it('busca ao digitar na lista, limpa pelo X e identifica conversas abertas por ícone',async()=>{
 const {cliente,buscar}=fixture(u=>u.pathname.endsWith('/conversas')?json({registros:[conversa(a,'Cliente fictício')],mais:false,pagina:0,contagens:{total:1,ia:0,humano:1,pausado:0,encerrada:0},contagensConferidasEm:em}):undefined);
 const {container}=render(<ChatOperacao cliente={cliente}/>);await screen.findByText('Cliente fictício');
 const campo=screen.getByRole('textbox',{name:'Buscar por nome ou telefone'});expect(container.querySelector('.lista-heading')?.contains(campo)).toBe(true);
 fireEvent.change(campo,{target:{value:'Cliente'}});await waitFor(()=>expect(buscar.mock.calls.some(([u])=>new URL(String(u),'https://ficticio.invalid').searchParams.get('busca')==='Cliente')).toBe(true));
 fireEvent.click(screen.getByRole('button',{name:'Limpar busca'}));expect(document.activeElement).toBe(campo);expect(campo).toHaveProperty('value','');
 await waitFor(()=>expect(new URL(String(buscar.mock.calls.filter(([u])=>String(u).includes('/conversas?')).at(-1)?.[0]),'https://ficticio.invalid').searchParams.get('busca')).toBe(''));
 const abertas=within(lista()).getByRole('button',{name:'Conversas abertas 1'});expect(abertas.querySelector('svg')).toBeTruthy();expect(abertas.textContent).toBe('1');
 expect(screen.queryByLabelText('Total de conversas')).toBeNull();expect(screen.queryByText('Ao vivo')).toBeNull();expect(screen.queryByRole('button',{name:'Próxima página'})).toBeNull();
});
it('gerenciar conversas não libera enviar, criar notas ou editar etiquetas',async()=>{
 const {cliente,buscar}=fixture(u=>u.pathname.endsWith('/sessao')?sessaoCom(['consultar','atender','mensagens.visualizar']):undefined);
 render(<ChatOperacao cliente={cliente}/>);fireEvent.click(await within(await screen.findByRole('region',{name:'Lista de conversas'})).findByRole('button',{name:/Conversa A fictícia/}));
 expect(await screen.findByText(/Enviar mensagens exige a permissão Adicionar/)).toBeTruthy();
 expect(screen.getByRole('button',{name:'Assumir atendimento humano'})).toHaveProperty('disabled',false);
 expect(screen.getByRole('button',{name:'Editar etiquetas'})).toHaveProperty('disabled',true);
 expect(screen.getByRole('button',{name:'Adicionar'})).toHaveProperty('disabled',true);
 expect(screen.queryByRole('textbox',{name:'Mensagem'})).toBeNull();
 expect(buscar.mock.calls.some(([u])=>String(u).endsWith('/rascunho')||String(u).endsWith('/equipe'))).toBe(false);
 expect(within(screen.getByRole('navigation',{name:'Navegação de Atendimento'})).queryByRole('button',{name:'Conhecimento'})).toBeNull();
});
it('adicionar mensagens libera o compositor sem conceder edição de etiquetas ou agenda',async()=>{
 const {cliente}=fixture(u=>u.pathname.endsWith('/sessao')?sessaoCom(['consultar','atender','mensagens.visualizar','mensagens.adicionar']):undefined);
 render(<ChatOperacao cliente={cliente}/>);await abrir();
 expect(screen.getByRole('textbox',{name:'Mensagem'})).toBeTruthy();
 expect(screen.getByRole('button',{name:'Editar etiquetas'})).toHaveProperty('disabled',true);
 expect(screen.getByRole('button',{name:'Agendar compromisso'})).toHaveProperty('disabled',true);
 expect(screen.queryByRole('tab',{name:'Dúvidas do Agente'})).toBeNull();
 expect(screen.queryByRole('tab',{name:'Contatos'})).toBeNull();
});
it('adicionar notas funciona sem gerenciar conversas ou enviar mensagens',async()=>{
 const {cliente,buscar}=fixture(u=>u.pathname.endsWith('/sessao')?sessaoCom(['consultar','notas.visualizar','notas.adicionar']):undefined);
 render(<ChatOperacao cliente={cliente}/>);fireEvent.click(await within(await screen.findByRole('region',{name:'Lista de conversas'})).findByRole('button',{name:/Conversa A fictícia/}));
 fireEvent.click(await screen.findByRole('button',{name:'Adicionar'}));fireEvent.change(screen.getByRole('textbox',{name:'Texto da nota'}),{target:{value:'Nota fictícia autorizada'}});fireEvent.click(screen.getByRole('button',{name:'Salvar'}));
 await waitFor(()=>expect(buscar.mock.calls.some(([u,o])=>String(u).endsWith('/acao')&&JSON.parse(String(o?.body)).acao==='nota')).toBe(true));
 expect(screen.queryByRole('textbox',{name:'Mensagem'})).toBeNull();
});
it('IA somente leitura não consulta habilidades e bloqueia a alteração dos campos',async()=>{
 const {cliente,buscar}=fixture(u=>u.pathname.endsWith('/sessao')?sessaoCom(['consultar','ia.visualizar']):undefined);
 render(<ChatOperacao cliente={cliente} telaInicial="agente"/>);
 expect(screen.queryByRole('tab',{name:/Conhecimento/})).toBeNull();
 fireEvent.click(await screen.findByRole('tab',{name:'Ajustes'}));
 expect(await screen.findByRole('button',{name:'Provedor e modelo da agente'})).toHaveProperty('disabled',true);
 expect(screen.getByRole('button',{name:'Salvar configurações'})).toHaveProperty('disabled',true);
 expect(buscar.mock.calls.some(([u])=>String(u).endsWith('/agente/skills'))).toBe(false);
});
it('adicionar habilidade não permite editar as habilidades existentes',async()=>{
 const {cliente,buscar}=fixture(u=>u.pathname.endsWith('/sessao')?sessaoCom(['consultar','skills.visualizar','skills.adicionar']):u.pathname.endsWith('/agente/skills/configurar')?json({gravada:true}):undefined);
 render(<ChatOperacao cliente={cliente} telaInicial="agente"/>);
 expect(screen.queryByRole('tab',{name:'Visão geral'})).toBeNull();
 fireEvent.click(await screen.findByRole('button',{name:'Abrir Catálogo'}));
 expect(await screen.findByRole('textbox',{name:'Nome da skill'})).toHaveProperty('disabled',true);
 expect(screen.getByRole('checkbox',{name:'Habilitar Catálogo'})).toHaveProperty('disabled',true);
 fireEvent.click(screen.getByRole('button',{name:'Skills'}));
 fireEvent.click(await screen.findByRole('button',{name:'Adicionar habilidade'}));
 const nome=await screen.findByRole('textbox',{name:'Nome da skill'});expect(nome).toHaveProperty('disabled',false);
 fireEvent.change(nome,{target:{value:'Consulta fictícia'}});fireEvent.click(screen.getByRole('button',{name:'Salvar skills'}));
 await waitFor(()=>expect(buscar.mock.calls.some(([u])=>String(u).endsWith('/agente/skills/configurar'))).toBe(true));
 const body=JSON.parse(String(buscar.mock.calls.find(([u])=>String(u).endsWith('/agente/skills/configurar'))?.[1]?.body));
 expect(body.conteudo.skills).toHaveLength(2);expect(body.conteudo.skills[0]).toMatchObject({id:'catalogo',versao:2,nome:'Catálogo'});expect(body.conteudo.skills[1]).toMatchObject({nome:'Consulta fictícia',habilitada:false,versao:1});
 expect(buscar.mock.calls.some(([u])=>String(u).endsWith('/agente/opcoes'))).toBe(false);
});
it('excluir habilidade exige confirmação e salvamento explícito do conjunto',async()=>{
 const {cliente,buscar}=fixture(u=>u.pathname.endsWith('/sessao')?sessaoCom(['consultar','skills.visualizar','skills.excluir']):u.pathname.endsWith('/agente/skills/configurar')?json({gravada:true}):undefined);
 render(<ChatOperacao cliente={cliente} telaInicial="agente"/>);fireEvent.click(await screen.findByRole('button',{name:'Abrir Catálogo'}));fireEvent.click(await screen.findByRole('button',{name:'Remover habilidade Catálogo'}));
 expect(buscar.mock.calls.some(([,o])=>o?.method==='POST')).toBe(false);fireEvent.click(await screen.findByRole('button',{name:'Confirmar remoção da habilidade'}));
 expect(screen.queryByRole('textbox',{name:'Nome da skill'})).toBeNull();expect(screen.queryByRole('button',{name:'Abrir Catálogo'})).toBeNull();expect(buscar.mock.calls.some(([,o])=>o?.method==='POST')).toBe(false);
 fireEvent.click(screen.getByRole('button',{name:'Salvar skills'}));await waitFor(()=>expect(buscar.mock.calls.some(([u])=>String(u).endsWith('/agente/skills/configurar'))).toBe(true));
 expect(JSON.parse(String(buscar.mock.calls.find(([u])=>String(u).endsWith('/agente/skills/configurar'))?.[1]?.body)).conteudo.skills).toEqual([]);
});
const totaisConversas={total:60,ia:20,humano:30,pausado:10,encerrada:7};
it('mantém balões e pendências durante atualização silenciosa; mostra o contato e o responsável do HUB',async()=>{
 let notificar:()=>void=()=>{};let liberar:((r:Response)=>void)|null=null,atualizando=false;
 const dados={registros:[{...conversa(a,'Cliente fictício'),responsavelId:'usuario-ficticio',pendentesResposta:3}],mais:false,pagina:0,contagens:{...totaisConversas,pendentesResposta:3,conversasPendentes:1},contagensConferidasEm:em};
 const {cliente}=fixture(u=>{
  if(u.pathname.endsWith('/conversas'))return atualizando?new Promise<Response>(r=>{liberar=r;}):json(dados);
  if(u.pathname.endsWith('/historico'))return json({conversa:dados.registros[0],proxima:null,registros:[{id:mensagem,conversaId:a,autor:'cliente',autorId:null,conteudo:'Texto sem resposta',tipo:'text',estado:'recebido',criadaEm:em,anexoId:null,citadaId:null}]});
 });
 vi.spyOn(cliente,'observarChat').mockImplementation((f,conexao)=>{notificar=f;conexao(true);return()=>{};});
 const {container}=render(<ChatOperacao cliente={cliente}/>);await abrir('Cliente fictício');
 const balao=container.querySelector('.balao');expect(balao?.querySelector('strong')?.textContent).toBe('Cliente fictício');
 expect(container.querySelector('.responsavel-chat')?.textContent).toBe('Responsável: Pessoa de teste');
 expect(screen.getByLabelText('Mensagens pendentes de resposta').textContent).toContain('3');
 expect(container.querySelector('.lista-heading')?.contains(screen.getByRole('textbox',{name:'Buscar por nome ou telefone'}))).toBe(true);
 expect(screen.getByRole('button',{name:'Responder a esta mensagem'}).querySelector('svg')).toBeTruthy();
 atualizando=true;notificar();await waitFor(()=>expect(liberar).not.toBeNull());
 expect(container.querySelector('.balao')).toBe(balao);expect(screen.queryByText('Carregando…')).toBeNull();expect(screen.getByLabelText('Mensagens pendentes de resposta').textContent).toContain('3');
 liberar!(json(dados));await waitFor(()=>expect(container.querySelector('.lista-item')).toBeTruthy());expect(screen.queryByText('Ao vivo')).toBeNull();expect(container.querySelector('.balao')).toBe(balao);
});
it.each([['video','video/mp4','video'],['sticker','image/webp','img'],['image','image/jpeg','img'],['audio','audio/ogg','audio']] as const)('abre %s recebido pelo serviço autenticado e libera o recurso ao fechar',async(tipo,mime,seletor)=>{
 const {cliente}=fixture(u=>u.pathname.endsWith('/historico')?json({registros:[{id:mensagem,conversaId:a,autor:'cliente',autorId:null,conteudo:'Mídia fictícia',tipo,estado:'recebido',criadaEm:em,anexoId:contato,citadaId:null}],proxima:null,conversa:conversa(a,'Conversa A fictícia')}):undefined);
 const carregar=vi.spyOn(cliente,'arquivo').mockResolvedValue(new Blob(['fixture'],{type:mime}));
 const revogar=vi.fn(),OriginalURL=URL;vi.stubGlobal('URL',class extends OriginalURL{static createObjectURL(){return 'blob:fixture';}static revokeObjectURL(url:string){revogar(url);}});
 try{const tela=render(<ChatOperacao cliente={cliente}/>);await abrir();await waitFor(()=>expect(tela.container.querySelector('.operacao-anexo '+seletor)?.getAttribute('src')).toBe('blob:fixture'));expect(carregar).toHaveBeenCalledOnce();if(tipo==='video')expect(tela.container.querySelector('video')?.hasAttribute('controls')).toBe(true);tela.unmount();expect(revogar).toHaveBeenCalledWith('blob:fixture');}finally{vi.unstubAllGlobals();}
});
it('mostra todas as quantidades do servidor, sem limitar os totais à página ou à categoria selecionada',async()=>{
 const {cliente,buscar}=fixture(u=>u.pathname.endsWith('/conversas')?json({registros:[{...conversa(a,'Instagram fictício'),canal:'instagram'},{...conversa(b,'Facebook fictício'),canal:'facebook'}],mais:true,pagina:Number(u.searchParams.get('pagina')),contagens:totaisConversas,contagensConferidasEm:em}):undefined);render(<ChatOperacao cliente={cliente}/>);await screen.findByRole('img',{name:'Canal Instagram'});expect(screen.getByRole('img',{name:'Canal Facebook'})).toBeTruthy();const filtros=within(lista()).getByLabelText('Filtros rápidos de conversas');expect(within(filtros).getAllByRole('button').map(b=>b.textContent)).toEqual(['60','Donatella20','Humano30','10','7']);fireEvent.click(within(filtros).getByRole('button',{name:'Humano 30'}));await waitFor(()=>expect(buscar.mock.calls.some(([u])=>String(u).includes('estado=humano'))).toBe(true));await waitFor(()=>expect(within(filtros).getByRole('button',{name:'Conversas abertas 60'})).toBeTruthy());expect(buscar.mock.calls.some(([,o])=>o?.method!=='GET')).toBe(false);
});
it('filtro de canal consulta o servidor, reinicia a página e preserva a busca',async()=>{
 const {cliente,buscar}=fixture(u=>u.pathname.endsWith('/conversas')?json({registros:[{...conversa(a,'Sem identidade fictícia'),canal:'nao_identificado'}],mais:true,pagina:Number(u.searchParams.get('pagina')),contagens:totaisConversas,contagensConferidasEm:em}):undefined);render(<ChatOperacao cliente={cliente}/>);await screen.findByText('Sem canal identificado');fireEvent.change(screen.getByRole('textbox',{name:'Buscar por nome ou telefone'}),{target:{value:'Fictícia'}});await waitFor(()=>expect(buscar.mock.calls.some(([u])=>String(u).includes('busca=Fict'))).toBe(true));Object.defineProperties(lista(),{clientHeight:{configurable:true,value:300},scrollHeight:{configurable:true,value:1000},scrollTop:{configurable:true,value:700,writable:true}});fireEvent.scroll(lista());await waitFor(()=>expect(buscar.mock.calls.some(([u])=>String(u).includes('pagina=1'))).toBe(true));fireEvent.click(screen.getByRole('button',{name:'Filtros'}));fireEvent.click(await screen.findByRole('combobox',{name:'Filtrar canal'}));const opcao=await screen.findByRole('option',{name:'Instagram'});fireEvent.pointerDown(opcao,{pointerType:'mouse'});fireEvent.click(opcao);await waitFor(()=>expect(buscar.mock.calls.some(([u])=>{const q=new URL(String(u),'https://ficticio.invalid').searchParams;return q.get('canal')==='instagram'&&q.get('pagina')==='0'&&q.get('busca')==='Fictícia';})).toBe(true));expect(screen.queryByRole('img',{name:'Canal WhatsApp'})).toBeNull();
});
it('sem contagens ou com falha de atualização não apresenta números inventados ou antigos como atuais',async()=>{
 let falha=false;const {cliente}=fixture(u=>u.pathname.endsWith('/conversas')?falha?json({},503):json({registros:[conversa(a,'Conversa fictícia')],mais:false,pagina:0,contagens:totaisConversas,contagensConferidasEm:em}):undefined);render(<ChatOperacao cliente={cliente}/>);await waitFor(()=>expect(within(lista()).getByRole('button',{name:'Conversas abertas 60'})).toBeTruthy());falha=true;window.dispatchEvent(new Event('online'));await waitFor(()=>expect(within(lista()).getByRole('button',{name:'Conversas abertas —'})).toBeTruthy());expect(within(lista()).queryByRole('button',{name:'Conversas abertas 60'})).toBeNull();
});
async function abrir(nome='Conversa A fictícia'){await waitFor(()=>expect(within(lista()).queryByRole('button',{name:new RegExp(nome)})).toBeTruthy());fireEvent.click(within(lista()).getByRole('button',{name:new RegExp(nome)}));await waitFor(()=>expect(screen.getByRole('textbox',{name:'Mensagem'}).hasAttribute('disabled')).toBe(false));}
afterEach(()=>{cleanup();sessionStorage.clear();vi.restoreAllMocks();history.replaceState(null,'','/');});
it('mostra o nome registrado da agente com indicador de IA, sem rotular a mensagem humana como agente',async()=>{
 const registros=[{id:mensagem,conversaId:a,autor:'ia',autorId:'agente-ficticia',autorNome:'Agente fictícia',conteudo:'Resposta isolada da IA',tipo:'text',estado:'recebido',criadaEm:em,anexoId:null,citadaId:null},{id:contato,conversaId:a,autor:'humano',autorId:'usuario-ficticio',autorNome:null,conteudo:'Resposta humana isolada',tipo:'text',estado:'aceito_simulado',criadaEm:em,anexoId:null,citadaId:null}];
 const {cliente}=fixture(u=>u.pathname.endsWith('/historico')?json({registros,proxima:null,conversa:conversa(a,'Conversa A fictícia')}):undefined);
 render(<ChatOperacao cliente={cliente}/>);await abrir();const ia=screen.getByText('Resposta isolada da IA').closest('article')!,humano=screen.getByText('Resposta humana isolada').closest('article')!;
 expect(within(ia).getByText('Agente fictícia',{exact:true})).toBeTruthy();expect(within(ia).getByRole('img',{name:'Resposta da IA'})).toBeTruthy();expect(within(humano).getByText('Pessoa de teste',{exact:true})).toBeTruthy();expect(within(humano).queryByRole('img',{name:'Resposta da IA'})).toBeNull();expect(humano.classList.contains('agente-ia')).toBe(false);
});
it('troca não lidas por relógio amarelo e mantém pendências após a leitura',async()=>{
 let lida=false;const c=()=>({...conversa(a,'Conversa A fictícia'),pendentesResposta:2,naoLidas:lida?0:2});
 const {cliente,buscar}=fixture((u,o)=>{
  if(u.pathname.endsWith('/conversas'))return json({registros:[c()],mais:false,pagina:0,contagens:{total:1,ia:0,humano:1,pausado:0,encerrada:0,pendentesResposta:2,conversasPendentes:1},contagensConferidasEm:em});
  if(u.pathname.endsWith('/historico'))return json({registros:[{id:mensagem,conversaId:a,autor:'cliente',autorId:null,conteudo:'Olá fictício',tipo:'text',estado:'recebido',criadaEm:em,anexoId:null,citadaId:null}],proxima:null,conversa:c()});
  if(u.pathname.endsWith('/leitura')){expect(JSON.parse(String(o?.body))).toEqual({mensagemIds:[mensagem]});lida=true;return json({naoLidas:0,pendentesResposta:2});}
 });
 render(<ChatOperacao cliente={cliente}/>);await screen.findByLabelText('2 mensagens não lidas; 2 pendentes de resposta');await abrir();
 await screen.findByRole('img',{name:'2 mensagens lidas aguardando resposta'});expect(screen.getByLabelText('Mensagens pendentes de resposta').textContent).toContain('2');
 expect(buscar.mock.calls.filter(([u])=>String(u).endsWith('/leitura'))).toHaveLength(1);
});
it('encerra ao lado da tomada humana e limpa a seleção, mantendo consulta de encerrados',async()=>{
 let encerrada=false;const {cliente,buscar}=fixture((u,o)=>{
  if(u.pathname.endsWith('/acao')){expect(JSON.parse(String(o?.body)).acao).toBe('encerrar');encerrada=true;return json({gravada:true});}
  if(u.pathname.endsWith('/conversas'))return json({registros:encerrada?(u.searchParams.get('estado')==='encerrada'?[{...conversa(a,'Conversa A fictícia'),estado:'encerrada'}]:[]):[conversa(a,'Conversa A fictícia')],mais:false,pagina:0});
 });
 const {container}=render(<ChatOperacao cliente={cliente}/>);await abrir();const assumir=screen.getByRole('button',{name:'Assumir atendimento humano'}),encerrar=screen.getByRole('button',{name:'Encerrar conversa'});expect(assumir.parentElement).toBe(encerrar.parentElement);expect(assumir.closest('.chat-header')).toBeTruthy();expect(assumir.parentElement).toBe(screen.getByRole('button',{name:'Mostrar detalhes do contato'}).parentElement);expect(assumir.textContent).toBe('');expect(encerrar.textContent).toBe('');expect(assumir.title).toBe('Assumir atendimento humano');expect(encerrar.title).toBe('Encerrar conversa');expect(container.querySelector('.composer .chat-acoes-atendimento')).toBeNull();
 fireEvent.click(encerrar);await screen.findByText('Escolha uma conversa');await waitFor(()=>expect(container.querySelector('.lista-item')).toBeNull());
 fireEvent.click(within(lista()).getByRole('button',{name:'Encerrado —'}));await waitFor(()=>expect(buscar.mock.calls.some(([u])=>String(u).includes('estado=encerrada'))).toBe(true));await screen.findByText('Conversa A fictícia');
});
it('Enter envia uma vez; Shift+Enter e composição não enviam',async()=>{
 let liberar:(v:Response)=>void=()=>undefined;const {cliente,buscar}=fixture((u)=>u.pathname.endsWith('/mensagens/envio')?new Promise<Response>(r=>{liberar=r;}):undefined);
 render(<ChatOperacao cliente={cliente}/>);await abrir();const campo=screen.getByRole('textbox',{name:'Mensagem'});
 fireEvent.change(campo,{target:{value:'Texto fictício'}});fireEvent.keyDown(campo,{key:'Enter',shiftKey:true});fireEvent.keyDown(campo,{key:'Enter',isComposing:true,keyCode:229});expect(buscar.mock.calls.some(([u])=>String(u).endsWith('/mensagens/envio'))).toBe(false);
 fireEvent.keyDown(campo,{key:'Enter'});fireEvent.keyDown(campo,{key:'Enter',repeat:true});await waitFor(()=>expect(buscar.mock.calls.filter(([u])=>String(u).endsWith('/mensagens/envio'))).toHaveLength(1));
 liberar(json({id:mensagem,estado:'aceito_simulado'}));await waitFor(()=>expect(campo).toHaveProperty('value',''));
});
it.each(['ia','pausado'])('em %s preserva o rascunho, mas exige assumir antes de qualquer envio',async(estado)=>{
 let assumida=false;const {cliente,buscar}=fixture((u,o)=>{
  if(u.pathname.endsWith('/historico'))return json({registros:[],proxima:null,conversa:{...conversa(a,'Conversa A fictícia'),estado:assumida?'humano':estado,versao:assumida?2:1}});
  if(u.pathname.includes('/acao')){assumida=JSON.parse(String(o?.body)).acao==='assumir';return json({gravada:true});}
 });render(<ChatOperacao cliente={cliente}/>);await abrir();fireEvent.change(screen.getByRole('textbox',{name:'Mensagem'}),{target:{value:'Rascunho antes de assumir'}});expect(screen.getByText(/Assuma o atendimento antes de enviar/)).toBeTruthy();expect(screen.getByRole('button',{name:'Enviar'})).toHaveProperty('disabled',true);expect(screen.getByRole('button',{name:'Template'})).toHaveProperty('disabled',true);expect(buscar.mock.calls.some(([u])=>String(u).endsWith('/mensagens/envio'))).toBe(false);
 fireEvent.click(screen.getByRole('button',{name:'Mais ações da conversa'}));fireEvent.click(screen.getByRole('button',{name:'Assumir atendimento humano'}));await waitFor(()=>expect(screen.getByRole('button',{name:'Enviar'})).toHaveProperty('disabled',false));expect(screen.getByRole('textbox',{name:'Mensagem'})).toHaveProperty('value','Rascunho antes de assumir');fireEvent.click(screen.getByRole('button',{name:'Enviar'}));await waitFor(()=>expect(buscar.mock.calls.some(([u,o])=>String(u).endsWith('/mensagens/envio')&&JSON.parse(String(o?.body)).versao===2)).toBe(true));
});
it('usa a API operacional, preserva visual/cadastro central e mantém envios reais desarmados',async()=>{
 const {cliente,buscar}=fixture();const {container}=render(<ChatOperacao cliente={cliente}/>);await abrir();expect(container.querySelector('.menu-cabecalho .marca .logo-mark')).toBeTruthy();expect(container.textContent).not.toContain('Boa comida');expect(screen.getByText('Envios reais desarmados')).toBeTruthy();expect(within(screen.getByRole('navigation',{name:'Navegação de Atendimento'})).queryByRole('link',{name:/Clientes/})).toBeNull();expect(screen.getByRole('link',{name:'Central de Clientes'}).getAttribute('href')).toBe('https://grazinghub.com.br/vendas/clientes');expect(screen.getByRole('link',{name:'Baixar documento'}).getAttribute('href')).toBe('/api/atendimento/operacao/anexo/'+contato);for(const [u]of buscar.mock.calls)expect(String(u)).toMatch(/^\/api\/atendimento\/operacao\//);
});
it('grava rascunho e mantém o texto ao alternar entre conversas',async()=>{
 const {cliente,buscar}=fixture();render(<ChatOperacao cliente={cliente}/>);await abrir();fireEvent.change(screen.getByRole('textbox',{name:'Mensagem'}),{target:{value:'Rascunho da A'}});await waitFor(()=>expect(buscar.mock.calls.some(([u,o])=>String(u).endsWith('/rascunho')&&o?.method==='PUT'&&JSON.parse(String(o.body)).texto==='Rascunho da A')).toBe(true));await abrir('Conversa B fictícia');expect((screen.getByRole('textbox',{name:'Mensagem'})as HTMLTextAreaElement).value).toBe('');await abrir();expect((screen.getByRole('textbox',{name:'Mensagem'})as HTMLTextAreaElement).value).toBe('Rascunho da A');
});
it('troca imediata de conversa não cancela a gravação do rascunho anterior',async()=>{
 const {cliente,buscar}=fixture();render(<ChatOperacao cliente={cliente}/>);await abrir();fireEvent.change(screen.getByRole('textbox',{name:'Mensagem'}),{target:{value:'Rascunho antes da troca'}});await abrir('Conversa B fictícia');await waitFor(()=>expect(buscar.mock.calls.some(([u,o])=>String(u).endsWith('/rascunho')&&o?.method==='PUT'&&JSON.parse(String(o.body)).conversaId===a&&JSON.parse(String(o.body)).texto==='Rascunho antes da troca')).toBe(true));expect((screen.getByRole('textbox',{name:'Mensagem'})as HTMLTextAreaElement).value).toBe('');
});
it('usa citação vinculada à conversa e confirma fila simulada, sem declarar entrega real',async()=>{
 const {cliente,buscar}=fixture();render(<ChatOperacao cliente={cliente}/>);await abrir();fireEvent.click(screen.getByRole('button',{name:'Responder a esta mensagem'}));fireEvent.change(screen.getByRole('textbox',{name:'Mensagem'}),{target:{value:'Resposta fictícia'}});fireEvent.click(screen.getByRole('button',{name:'Enviar'}));expect(await screen.findByText(/Mensagem registrada com transporte de teste/)).toBeTruthy();const envio=buscar.mock.calls.find(([u])=>String(u).endsWith('/mensagens/envio'));expect(JSON.parse(String(envio?.[1]?.body))).toMatchObject({conversaId:a,citadaId:mensagem,tipo:'text',texto:'Resposta fictícia'});expect(envio?.[1]?.headers).toEqual({'Content-Type':'application/json','X-CSRF-Token':'csrf-ficticio'});
});
it('resultado incerto conserva texto, impede repetição e mantém bloqueio ao reabrir a conversa',async()=>{
 const {cliente,buscar}=fixture(u=>u.pathname.endsWith('/mensagens/envio')?json({},503):undefined);render(<ChatOperacao cliente={cliente}/>);await abrir();fireEvent.change(screen.getByRole('textbox',{name:'Mensagem'}),{target:{value:'Texto preservado'}});fireEvent.click(screen.getByRole('button',{name:'Enviar'}));await screen.findByText(/Resultado incerto\. Confira/);expect((screen.getByRole('textbox',{name:'Mensagem'})as HTMLTextAreaElement).value).toBe('Texto preservado');expect((screen.getByRole('button',{name:'Enviar'})as HTMLButtonElement).disabled).toBe(true);await abrir('Conversa B fictícia');fireEvent.click(within(lista()).getByRole('button',{name:/Conversa A fictícia/}));await waitFor(()=>expect((screen.getByRole('button',{name:'Enviar'})as HTMLButtonElement).disabled).toBe(true));expect(buscar.mock.calls.filter(([u])=>String(u).endsWith('/mensagens/envio'))).toHaveLength(1);
});
it('histórico real somente leitura não habilita controles operacionais nem grava rascunho',async()=>{
 const {cliente,buscar}=fixture(u=>u.pathname.endsWith('/historico')?json({registros:[],proxima:null,conversa:conversa(a,'Conversa A fictícia',false)}):undefined);render(<ChatOperacao cliente={cliente}/>);await waitFor(()=>expect(within(lista()).queryByRole('button',{name:/Conversa A/})).toBeTruthy());fireEvent.click(within(lista()).getByRole('button',{name:/Conversa A/}));expect(await screen.findByText(/Histórico real protegido/)).toBeTruthy();expect(screen.queryByRole('textbox',{name:'Mensagem'})).toBeNull();expect(screen.queryByRole('button',{name:'Encerrar conversa'})).toBeNull();expect(buscar.mock.calls.some(([,o])=>o?.method==='PUT'||o?.method==='POST')).toBe(false);
});
it('conflito concorrente preserva a nota e explica a atualização necessária',async()=>{
 const {cliente}=fixture(u=>u.pathname.includes('/acao')?json({},409):undefined);render(<ChatOperacao cliente={cliente}/>);await abrir();fireEvent.click(screen.getByRole('button',{name:'Mais ações da conversa'}));fireEvent.click(screen.getByRole('button',{name:'Nota interna'}));fireEvent.change(screen.getByRole('textbox',{name:'Texto da nota'}),{target:{value:'Nota que não pode desaparecer'}});fireEvent.click(screen.getByRole('button',{name:'Salvar'}));expect((await screen.findAllByText(/Outro atendimento alterou/)).length).toBeGreaterThan(0);expect((screen.getByRole('textbox',{name:'Texto da nota'})as HTMLTextAreaElement).value).toBe('Nota que não pode desaparecer');
});
it('rota antiga de Configurações abre a área Donatella sem conceder permissão de horários',async()=>{
 history.replaceState(null,'','/operacao/configuracoes?ambiente=ensaio');const {cliente,buscar}=fixture(u=>u.pathname.endsWith('/sessao')?sessaoCom(['consultar','ia.visualizar']):undefined);render(<ChatOperacao cliente={cliente} telaInicial="configuracoes"/>);await screen.findByRole('heading',{name:'Donatella',level:1});expect(location.pathname).toBe('/operacao/agente');expect(location.search).toBe('?ambiente=ensaio');expect(screen.queryByLabelText('Início do atendimento')).toBeNull();expect(screen.queryByRole('button',{name:'Configurações'})).toBeNull();expect(buscar.mock.calls.some(([u,o])=>String(u).includes('/configuracao')||o?.method==='PUT')).toBe(false);
});
it.each([['tom','Skills','Tom de voz'],['conhecimento','Conhecimento','Pergunta fictícia']])('rota antiga /operacao/%s abre a aba %s da área Donatella',async(rota,aba,texto)=>{
 history.replaceState(null,'','/operacao/'+rota+'?ambiente=ensaio');const {cliente}=fixture(u=>u.pathname.endsWith('/conhecimento')?json({candidatos:[conhecimentoFixture]}):undefined);render(<ChatOperacao cliente={cliente} telaInicial={rota}/>);
 await screen.findByRole('heading',{name:'Donatella',level:1});expect(location.pathname).toBe('/operacao/agente');expect(location.search).toBe('?ambiente=ensaio');
 expect((await screen.findByRole('tab',{name:new RegExp('^'+aba)})).getAttribute('aria-selected')).toBe('true');expect((await screen.findAllByText(texto)).length).toBeGreaterThan(0);
});
it.each(['automacoes'])('em %s mostra o agregado efetivo dos pedidos sem ação de ativação ou escrita',async(tela)=>{
 const {cliente,buscar}=fixture();render(<ChatOperacao cliente={cliente} telaInicial={tela}/>);const painel=await screen.findByRole('region',{name:'Notificações de pedidos'});await within(painel).findByText('Recepção dos pedidos do site: desligada no servidor. Envios: desarmados. Notificações ligadas: 3.');expect(within(painel).getByText('Na fila: 2. Transferidas à fila de envio: 4. Canceladas ou não enviadas: 1.')).toBeTruthy();expect(painel.querySelector('time')?.getAttribute('datetime')).toBe(em);expect(within(painel).getByText(/A transferência à fila não comprova entrega/)).toBeTruthy();expect(within(painel).getByText(/Pausar a Donatella não suspende estas notificações/)).toBeTruthy();await within(painel).findByRole('heading',{name:'Pedido recebido'});expect(within(painel).getAllByRole('button').map(b=>b.textContent)).toEqual(['Salvar pedido recebido','Salvar saiu para entrega','Atualizar notificações de pedidos']);expect(within(painel).getAllByRole('button').filter(b=>b.textContent!=='Atualizar notificações de pedidos').every(b=>(b as HTMLButtonElement).disabled)).toBe(true);expect(within(painel).queryByRole('button',{name:/Ligar|Ativar|Liberar/})).toBeNull();expect(screen.queryByText(/Regras e timers da origem aguardam integração/)).toBeNull();expect(buscar.mock.calls.some(([,o])=>o?.method!=='GET')).toBe(false);
});
it('atualização de notificações só consulta o servidor e preserva a configuração ainda não salva',async()=>{
 let atualizar=false;const {cliente,buscar}=fixture(u=>u.pathname.endsWith('/status')?json({...estadoBase,woocommerce:{...estadoWoo,pendentes:atualizar?1:2}}):undefined);render(<ChatOperacao cliente={cliente} telaInicial="automacoes"/>);const inicio=await screen.findByRole('textbox',{name:'Intervalo em minutos'}),painel=await screen.findByRole('region',{name:'Notificações de pedidos'});await within(painel).findByText(/Na fila: 2\./);fireEvent.change(inicio,{target:{value:'30'}});atualizar=true;const antes=buscar.mock.calls.filter(([u])=>String(u).endsWith('/status')).length;fireEvent.click(within(painel).getByRole('button',{name:'Atualizar notificações de pedidos'}));await within(painel).findByText(/Na fila: 1\./);expect(buscar.mock.calls.filter(([u])=>String(u).endsWith('/status')).length).toBeGreaterThan(antes);expect(inicio).toHaveProperty('value','30');expect(screen.getByRole('button',{name:'Salvar acompanhamento'})).toHaveProperty('disabled',false);expect(buscar.mock.calls.some(([,o])=>o?.method!=='GET')).toBe(false);
});
it('sem agregado Woo a interface informa a lacuna, sem afirmar integração ou fila vazia',async()=>{
 const {cliente}=fixture(u=>u.pathname.endsWith('/status')?json(estadoBase):undefined);render(<ChatOperacao cliente={cliente} telaInicial="automacoes"/>);const painel=await screen.findByRole('region',{name:'Notificações de pedidos'});expect(await within(painel).findByText('Situação das notificações de pedidos ainda não informada pelo servidor.')).toBeTruthy();expect(within(painel).queryByText(/Notificações ligadas/)).toBeNull();expect(within(painel).queryByText(/Na fila:/)).toBeNull();
});
it('falha no status de pedidos não reapresenta contagens antigas como atuais e permite nova leitura',async()=>{
 let falha=false;const {cliente,buscar}=fixture(u=>u.pathname.endsWith('/status')?falha?json({},503):json({...estadoBase,woocommerce:{...estadoWoo,ultimaRecepcao:null}}):undefined);render(<ChatOperacao cliente={cliente} telaInicial="automacoes"/>);const painel=await screen.findByRole('region',{name:'Notificações de pedidos'});await within(painel).findByText(/Nenhuma recepção registrada/);falha=true;fireEvent.click(within(painel).getByRole('button',{name:'Atualizar notificações de pedidos'}));await within(painel).findByText('Não foi possível conferir as notificações de pedidos. Atualize para tentar novamente.');expect(within(painel).queryByText(/Na fila:/)).toBeNull();falha=false;fireEvent.click(within(painel).getByRole('button',{name:'Atualizar notificações de pedidos'}));expect(await within(painel).findByText(/Notificações ligadas: 3/)).toBeTruthy();expect(buscar.mock.calls.some(([,o])=>o?.method!=='GET')).toBe(false);
});
it('não substitui sessão recusada por demonstração ou dados fictícios',async()=>{
 const {cliente,buscar}=fixture(u=>u.pathname.endsWith('/sessao')?json({},401):undefined);render(<ChatOperacao cliente={cliente}/>);expect(await screen.findByRole('link',{name:'Entrar com a conta do HUB'})).toBeTruthy();expect(buscar).toHaveBeenCalledTimes(1);expect(screen.queryByRole('region',{name:'Lista de conversas'})).toBeNull();
});
it('sanitiza a busca antes de enviar e descarta marcação ativa no histórico',async()=>{
 const {cliente,buscar}=fixture(u=>u.pathname.endsWith('/historico')?json({registros:[{id:mensagem,conversaId:a,autor:'cliente',autorId:null,conteudo:'<script>alert(1)</script>',tipo:'text',estado:'recebido',criadaEm:em,anexoId:null,citadaId:null}],proxima:null,conversa:conversa(a,'Conversa A fictícia')}):undefined);const {container}=render(<ChatOperacao cliente={cliente}/>);await abrir();expect(screen.getByText('<script>alert(1)</script>')).toBeTruthy();expect(container.querySelector('script')).toBeNull();fireEvent.change(screen.getByRole('textbox',{name:'Buscar por nome ou telefone'}),{target:{value:'x'.repeat(119)+'\u0000'}});await waitFor(()=>expect(buscar.mock.calls.some(([u])=>String(u).includes('busca='+'x'.repeat(119)))).toBe(true));
});

it('usa o menu aprovado, recolhimento no rodapé e somente as três abas do Chat',async()=>{
 const {cliente}=fixture();const {container}=render(<ChatOperacao cliente={cliente}/>);await abrir();const marca=container.querySelector<HTMLElement>('.menu-cabecalho .marca')!;expect(within(marca).getByText('Grazing Atendimentos')).toBeTruthy();expect(within(marca).getByText('by Grazing Table & Co')).toBeTruthy();expect(within(marca).getByRole('img',{name:'Grazing Atendimentos'})).toBeTruthy();expect(within(marca).queryByText('Grazing HUB')).toBeNull();const nav=screen.getByRole('navigation',{name:'Navegação de Atendimento'});expect(within(nav).getAllByRole('button').map(b=>b.getAttribute('aria-label'))).toEqual(['Pipeline','Chat','Agenda','Templates','Automações','Meta WhatsApp','Donatella']);expect(within(nav).getByRole('button',{name:'Meta WhatsApp'}).querySelector('.lucide-sparkles')).toBeTruthy();expect(within(screen.getByRole('tablist',{name:'Áreas do Chat'})).getAllByRole('tab').map(t=>t.textContent)).toEqual(['Conversas','Dúvidas do Agente','Contatos']);const recolher=screen.getByRole('button',{name:'Recolher menu'});expect(recolher.closest('.menu-rodape')).toBeTruthy();expect(recolher.closest('.menu-cabecalho')).toBeNull();fireEvent.click(recolher);expect(container.querySelector('.operacao-chat.menu-recolhido')).toBeTruthy();expect(screen.getByRole('button',{name:'Expandir menu'})).toBeTruthy();expect(screen.getByRole('button',{name:'Filtros'}).closest('form')?.querySelector('.campo-busca')).toBeTruthy();
});
it.each([1674,1024,390])('mantém o controle do rodapé acessível em %d px, com expansão e menu móvel preservados',async(largura)=>{
 const filtrar=(regras:CSSRuleList):string=>Array.from(regras).map(regra=>{
  if(regra.type===CSSRule.STYLE_RULE)return regra.cssText;
  if(regra.type!==CSSRule.MEDIA_RULE)return '';
  const media=regra as CSSMediaRule,min=media.conditionText.match(/min-width:\s*(\d+)px/),max=media.conditionText.match(/max-width:\s*(\d+)px/);
  return (min||max)&&(!min||largura>=Number(min[1]))&&(!max||largura<=Number(max[1]))?filtrar(media.cssRules):'';
 }).join('\n');
 const css=['../../apps/atendimento/preview/preview.css','../../apps/atendimento-chat-consulta/consulta.css','../../apps/atendimento-chat-consulta/operacao.css'].map(caminho=>{
  const fonte=document.createElement('style');fonte.textContent=readFileSync(new URL(caminho,import.meta.url),'utf8');document.head.append(fonte);const regras=filtrar(fonte.sheet!.cssRules);fonte.remove();return regras;
 }).join('\n'),estilo=document.createElement('style');estilo.textContent=css;document.head.append(estilo);vi.stubGlobal('innerWidth',largura);
 try{
  const {cliente}=fixture(),{container}=render(<ChatOperacao cliente={cliente}/>);await waitFor(()=>expect(screen.getByRole('tab',{name:'Conversas'})).toBeTruthy());
  if(largura<800)fireEvent.click(screen.getByRole('button',{name:'Abrir menu'}));
  const controle=screen.getByRole('button',{name:largura<800?'Fechar menu':'Recolher menu'});expect(getComputedStyle(controle).display).toBe('inline-flex');expect(controle.closest('.menu-rodape')).toBeTruthy();
  if(largura>=800){
   const marca=container.querySelector('.marca>div')!;expect(getComputedStyle(marca).display).not.toBe('none');fireEvent.click(controle);const expandir=screen.getByRole('button',{name:'Expandir menu'});expect(getComputedStyle(expandir).display).toBe('inline-flex');expect(getComputedStyle(marca).display).toBe('none');fireEvent.click(expandir);expect(getComputedStyle(marca).display).not.toBe('none');expect(screen.getByRole('button',{name:'Recolher menu'})).toBeTruthy();
  }else{expect(container.querySelector('.menu-lateral.aberto')).toBeTruthy();fireEvent.click(controle);expect(container.querySelector('.menu-lateral.aberto')).toBeNull();}
 }finally{estilo.remove();vi.unstubAllGlobals();}
});
it('aba Contatos consulta a VPS, preserva identidade e pesquisa sem mesclar registros',async()=>{
 const {cliente,buscar}=fixture();render(<ChatOperacao cliente={cliente}/>);await abrir();fireEvent.click(screen.getByRole('tab',{name:'Contatos'}));const contatos=await screen.findByRole('region',{name:'Lista de contatos'});fireEvent.click(await within(contatos).findByRole('button',{name:/Contato fictício/}));expect(within(screen.getByRole('region',{name:'Contato selecionado'})).getByText('Sem vínculo confirmado')).toBeTruthy();fireEvent.click(screen.getByRole('button',{name:'Pesquisar conversas deste contato'}));await waitFor(()=>expect(buscar.mock.calls.some(([u])=>String(u).includes('/conversas?busca=000-000'))).toBe(true));expect(buscar.mock.calls.some(([u,o])=>String(u).includes('/contatos')&&o?.method==='GET')).toBe(true);expect(buscar.mock.calls.some(([u])=>String(u).startsWith('http'))).toBe(false);
});
it('posição e autoria dos balões vêm do autor registrado, incluindo texto de IA citado pelo cliente',async()=>{
 const registros=[['cliente','Cliente citou a Donatella'],['ia','Resposta da agente'],['humano','Resposta humana'],['automacao','Notificação do pedido']].map(([autor,conteudo],i)=>({id:'ficticio-'+i,conversaId:a,autor,autorId:autor==='humano'?'usuario-ficticio':null,autorNome:autor==='humano'?'Atendente confirmado':null,conteudo,tipo:'text',estado:'recebido',criadaEm:em,anexoId:null,citadaId:null}));const {cliente}=fixture(u=>u.pathname.endsWith('/historico')?json({registros,proxima:null,conversa:conversa(a,'Conversa A fictícia')}):undefined);render(<ChatOperacao cliente={cliente}/>);await abrir();expect(screen.getByText('Cliente citou a Donatella').closest('article')?.className).toBe('balao cliente');expect(screen.getByText('Resposta da agente').closest('article')?.className).toBe('balao equipe agente-ia');expect(within(screen.getByText('Resposta da agente').closest('article')!).getByRole('img',{name:'Resposta da IA'})).toBeTruthy();expect(screen.getByText('Atendente confirmado',{exact:true})).toBeTruthy();expect(screen.queryByText(/Atendente humano/)).toBeNull();expect(screen.getByText('Automação de pedido')).toBeTruthy();expect(screen.queryByText('Boa comida aproxima pessoas.')).toBeNull();
});
it('provedor e modelo são reais, indisponíveis não viram opção e salvar preserva estado desligado',async()=>{
 const {cliente,buscar}=fixture(u=>u.pathname.endsWith('/agente/opcoes')?json({principal:'anthropic',provedores:[{id:'anthropic',nome:'Anthropic',configurado:true,disponivel:true,testado:false,modelos:[{id:'claude-fixture',nome:'Claude de teste',disponivel:true,testado:false},{id:'claude-outro',nome:'Outro Claude de teste',disponivel:true,testado:false}]},{id:'google',nome:'Google',configurado:false,disponivel:false,testado:false,modelos:[]},{id:'openai',nome:'OpenAI',configurado:false,disponivel:false,testado:false,modelos:[]}]}):undefined);
 render(<ChatOperacao cliente={cliente} telaInicial="agente"/>);fireEvent.click(await screen.findByRole('tab',{name:'Ajustes'}));await screen.findByRole('button',{name:'Provedor e modelo da agente'});expect(screen.getAllByText('Não configurado')).toHaveLength(2);fireEvent.click(screen.getByRole('button',{name:'Provedor e modelo da agente'}));fireEvent.click(await screen.findByRole('button',{name:'Gemini'}));expect(screen.queryByRole('radio')).toBeNull();expect(screen.getByText(/Nenhum modelo registrado/)).toBeTruthy();fireEvent.click(screen.getByRole('button',{name:'Claude'}));expect(screen.queryByRole('combobox',{name:'Modo da agente'})).toBeNull();fireEvent.click(await screen.findByRole('radio',{name:'Outro Claude de teste'}));expect(buscar.mock.calls.some(([u])=>String(u).endsWith('/agente/configurar'))).toBe(false);fireEvent.click(screen.getByRole('button',{name:'Salvar configurações'}));await waitFor(()=>expect(buscar.mock.calls.some(([u,o])=>String(u).endsWith('/agente/configurar')&&JSON.parse(String(o?.body)).conteudo.provedor==='anthropic')).toBe(true));const dados=JSON.parse(String(buscar.mock.calls.find(([u])=>String(u).endsWith('/agente/configurar'))?.[1]?.body));expect(dados).toMatchObject({versao:1,conteudo:{modo:'desligado',modelo:'claude-outro',autoridadeAutomatica:false,custoCentavosDia:0,moedaOrcamento:'USD'}});expect(buscar.mock.calls.some(([u])=>String(u).endsWith('/agente/controle'))).toBe(false);
});
it('skills preservam escopo, ferramenta, versão e responsável até a gravação explícita',async()=>{
 const {cliente,buscar}=fixture(u=>u.pathname.endsWith('/agente/skills/configurar')?json({gravada:true}):undefined);render(<ChatOperacao cliente={cliente} telaInicial="agente"/>);fireEvent.click(await screen.findByRole('tab',{name:'Skills'}));fireEvent.click(await screen.findByRole('checkbox',{name:'Habilitar Catálogo'}));expect(buscar.mock.calls.some(([u])=>String(u).endsWith('/agente/skills/configurar'))).toBe(false);fireEvent.click(screen.getByRole('button',{name:'Salvar skills'}));await waitFor(()=>expect(buscar.mock.calls.some(([u])=>String(u).endsWith('/agente/skills/configurar'))).toBe(true));const d=JSON.parse(String(buscar.mock.calls.find(([u])=>String(u).endsWith('/agente/skills/configurar'))?.[1]?.body));expect(d).toMatchObject({versao:4,conteudo:{skills:[{id:'catalogo',habilitada:false,escopo:['produto'],ferramentas:['search_products'],versao:2,responsavelId:'responsavel-ficticio'}]}});
});
it('tom de voz respeita limites e mantém edição quando o servidor recusa a gravação',async()=>{
 const {cliente,buscar}=fixture(u=>u.pathname.endsWith('/agente/tom/configurar')?json({},403):undefined);render(<ChatOperacao cliente={cliente} telaInicial="tom"/>);const persona=await screen.findByRole('textbox',{name:'Persona'});fireEvent.change(persona,{target:{value:'Nova persona fictícia'}});fireEvent.blur(persona);expect(buscar.mock.calls.some(([u])=>String(u).endsWith('/agente/tom/configurar'))).toBe(false);fireEvent.change(screen.getByRole('textbox',{name:/Termos preferidos/}),{target:{value:'x'.repeat(81)}});expect(screen.getByRole('textbox',{name:/Termos preferidos/})).toHaveProperty('value','Obrigada');expect(screen.getByText(/Use até 30 termos de 80 caracteres/)).toBeTruthy();expect(screen.getByRole('button',{name:'Salvar tom de voz'})).toHaveProperty('disabled',true);fireEvent.change(screen.getByRole('textbox',{name:/Termos preferidos/}),{target:{value:'Obrigada\nVamos conferir'}});fireEvent.click(screen.getByRole('button',{name:'Salvar tom de voz'}));await screen.findByRole('alert');expect(persona).toHaveProperty('value','Nova persona fictícia');expect(screen.queryByText('Tom de voz gravado com nova versão no servidor.')).toBeNull();const d=JSON.parse(String(buscar.mock.calls.find(([u])=>String(u).endsWith('/agente/tom/configurar'))?.[1]?.body));expect(d).toMatchObject({versao:3,conteudo:{termosPreferidos:['Obrigada','Vamos conferir']}});
});
it('configuração dedicada recusada não busca definições privadas nem simula agente',async()=>{
 const {cliente,buscar}=fixture(u=>u.pathname.endsWith('/sessao')?json({usuario:{id:'usuario',nome:'Somente consulta',perfilId:'perfil',permissoes:['consultar']},csrf:'fixture',modo:'homologacao',escritasReais:false}):undefined);render(<ChatOperacao cliente={cliente} telaInicial="agente"/>);expect(await screen.findByText(/Sua conta precisa da permissão de visualizar esta área/)).toBeTruthy();expect(buscar.mock.calls.some(([u])=>String(u).includes('/agente'))).toBe(false);expect(screen.queryByRole('button',{name:'Salvar configurações'})).toBeNull();
});
it('troca de área pede descarte e conserva a edição do tom ao continuar editando',async()=>{
 const {cliente,buscar}=fixture();render(<ChatOperacao cliente={cliente} telaInicial="tom"/>);const persona=await screen.findByRole('textbox',{name:'Persona'});fireEvent.change(persona,{target:{value:'Edição fictícia não salva'}});fireEvent.click(within(screen.getByRole('navigation',{name:'Navegação de Atendimento'})).getByRole('button',{name:'Chat'}));expect(await screen.findByText('Há alterações sem salvar')).toBeTruthy();fireEvent.click(screen.getByRole('button',{name:'Continuar editando'}));expect(persona).toHaveProperty('value','Edição fictícia não salva');fireEvent.click(within(screen.getByRole('navigation',{name:'Navegação de Atendimento'})).getByRole('button',{name:'Chat'}));fireEvent.click(await screen.findByRole('button',{name:'Descartar e continuar'}));await screen.findByRole('region',{name:'Lista de conversas'});expect(buscar.mock.calls.some(([u])=>String(u).endsWith('/agente/tom/configurar'))).toBe(false);
});
it('abas do Chat respondem ao teclado sem acrescentar canais como outras abas',async()=>{
 const {cliente}=fixture();render(<ChatOperacao cliente={cliente}/>);await abrir();const tab=screen.getByRole('tab',{name:'Conversas'});tab.focus();fireEvent.keyDown(tab,{key:'ArrowRight'});expect(screen.getByRole('tab',{name:'Dúvidas do Agente'})).toHaveProperty('tabIndex',0);fireEvent.keyDown(screen.getByRole('tab',{name:'Dúvidas do Agente'}),{key:'End'});await screen.findByRole('region',{name:'Lista de contatos'});expect(screen.getByRole('tab',{name:'Contatos'}).getAttribute('aria-selected')).toBe('true');
});

const conhecimentoFixture={id:'conhecimento-ficticio',empresaId:'empresa-ficticia',fingerprint:'fixture',revisao:2,versoes:[{versao:1,estado:'aprovado',pergunta:'Pergunta fictícia',resposta:'Resposta fictícia',categoria:'procedimento',escopo:'oficial',condicoes:'Apenas teste',vigenteDe:em,vigenteAte:'2027-12-01T00:00:00.000Z',autorId:'autor-ficticio',criadaEm:em,fonteCasoId:'caso-ficticio',conflitos:[],minimizacaoRevisada:true,responsavelId:'responsavel-ficticio'}]};
it('arquivar conhecimento exige motivo, confirmação e conserva a falha do servidor',async()=>{
 const {cliente,buscar}=fixture(u=>u.pathname.endsWith('/conhecimento')?json({candidatos:[conhecimentoFixture]}):u.pathname.endsWith('/conhecimento/revogar')?json({},403):undefined);render(<ChatOperacao cliente={cliente} telaInicial="conhecimento"/>);fireEvent.click(await screen.findByRole('button',{name:/Pergunta fictícia/}));fireEvent.click(screen.getByRole('button',{name:'Arquivar'}));const confirmar=await screen.findByRole('button',{name:'Confirmar arquivamento'});expect(confirmar).toHaveProperty('disabled',true);expect(buscar.mock.calls.some(([u])=>String(u).endsWith('/conhecimento/revogar'))).toBe(false);fireEvent.change(screen.getByRole('textbox',{name:'Por que arquivar?'}),{target:{value:'Motivo fictício'}});fireEvent.click(confirmar);await screen.findByRole('alert');expect(screen.queryByText(/A Donatella deixou de usar/)).toBeNull();expect(screen.getByRole('textbox',{name:'Por que arquivar?'})).toHaveProperty('value','Motivo fictício');const d=JSON.parse(String(buscar.mock.calls.find(([u])=>String(u).endsWith('/conhecimento/revogar'))?.[1]?.body));expect(d).toEqual({id:'conhecimento-ficticio',revisao:2,motivo:'Motivo fictício'});
});

it('exibe as notas gravadas com autoria e preserva a mensagem quando a janela está fechada',async()=>{
 const {cliente}=fixture(u=>u.pathname.endsWith('/historico')?json({registros:[],notas:[{id:mensagem,autorId:'usuario-ficticio',texto:'Nota persistida no servidor',criadaEm:em}],proxima:null,conversa:conversa(a,'Conversa A fictícia')}):u.pathname.endsWith('/mensagens/envio')?json({erro:'OPERACAO_JANELA_FECHADA'},400):undefined);render(<ChatOperacao cliente={cliente}/>);await abrir();expect(screen.getByText('Nota persistida no servidor')).toBeTruthy();fireEvent.change(screen.getByRole('textbox',{name:'Mensagem'}),{target:{value:'Texto que aguarda modelo'}});fireEvent.click(screen.getByRole('button',{name:'Enviar'}));expect(await screen.findByText(/A janela de resposta do WhatsApp terminou/)).toBeTruthy();expect((screen.getByRole('textbox',{name:'Mensagem'}) as HTMLTextAreaElement).value).toBe('Texto que aguarda modelo');
});

it('transferência distingue pessoas com o mesmo nome pelo identificador do servidor',async()=>{
 const {cliente,buscar}=fixture(u=>u.pathname.endsWith('/equipe')?json({usuarios:[{id:a,nome:'Nome repetido'},{id:b,nome:'Nome repetido'}],equipes:[]}):undefined);render(<ChatOperacao cliente={cliente}/>);await abrir();fireEvent.click(screen.getByRole('button',{name:'Transferir'}));await screen.findByRole('combobox',{name:'Responsável'});fireEvent.click(screen.getByRole('combobox',{name:'Responsável'}));const opcoes=await screen.findAllByRole('option',{name:'Nome repetido'});fireEvent.pointerDown(opcoes[1],{pointerType:'mouse'});fireEvent.click(opcoes[1]);fireEvent.click(screen.getByRole('button',{name:'Salvar'}));await waitFor(()=>expect(buscar.mock.calls.some(([u,o])=>String(u).endsWith('/acao')&&JSON.parse(String(o?.body)).responsavelId===b)).toBe(true));
});

it('modelos usam parâmetros posicionais e formatos sem suporte ficam fora do seletor',async()=>{
 const {cliente,buscar}=fixture(u=>u.pathname.endsWith('/modelos')?json({registros:[{id:a,nome:'Confirmar',idioma:'pt_BR',estado:'APPROVED',variaveis:['1','2'],suportado:true},{id:b,nome:'Com botões',idioma:'pt_BR',estado:'APPROVED',variaveis:[],suportado:false}]}):undefined);render(<ChatOperacao cliente={cliente}/>);await abrir();fireEvent.click(screen.getByRole('button',{name:'Template'}));expect(await screen.findByRole('dialog',{name:'Enviar template'})).toBeTruthy();expect(screen.queryByRole('combobox',{name:'Template'})).toBeNull();expect(screen.queryByRole('radio',{name:/Com botões/})).toBeNull();fireEvent.click(await screen.findByRole('radio',{name:/Confirmar/}));fireEvent.change(screen.getByLabelText('Mensagem — variável 1'),{target:{value:'primeira'}});fireEvent.change(screen.getByLabelText('Mensagem — variável 2'),{target:{value:'segunda'}});fireEvent.click(screen.getByRole('button',{name:'Enviar template'}));await waitFor(()=>expect(buscar.mock.calls.some(([u,o])=>String(u).endsWith('/mensagens/envio')&&JSON.parse(String(o?.body)).tipo==='template'&&JSON.parse(String(o?.body)).variaveis.join(',')==='primeira,segunda')).toBe(true));
});

it('modelo mantém valores de cabeçalho e corpo separados na ordem fornecida pelo servidor',async()=>{
 const {cliente,buscar}=fixture(u=>u.pathname.endsWith('/modelos')?json({registros:[{id:a,nome:'Com cabeçalho',idioma:'pt_BR',estado:'APPROVED',variaveis:['header:1','1'],suportado:true}]}):undefined);render(<ChatOperacao cliente={cliente}/>);await abrir();fireEvent.click(screen.getByRole('button',{name:'Template'}));fireEvent.click(await screen.findByRole('radio',{name:/Com cabeçalho/}));const enviar=screen.getByRole('button',{name:'Enviar template'});fireEvent.change(screen.getByLabelText('Mensagem — variável 1'),{target:{value:'valor do corpo'}});expect(enviar).toHaveProperty('disabled',true);fireEvent.change(screen.getByLabelText('Cabeçalho — variável 1'),{target:{value:'valor do cabeçalho'}});fireEvent.click(enviar);await waitFor(()=>expect(buscar.mock.calls.some(([u,o])=>String(u).endsWith('/mensagens/envio')&&JSON.parse(String(o?.body)).tipo==='template'&&JSON.parse(String(o?.body)).variaveis.join(',')==='valor do cabeçalho,valor do corpo')).toBe(true));
});

it('mostra o nome de autoria histórica comprovado pelo serviço sem inferir identidade',async()=>{
 const {cliente}=fixture(u=>u.pathname.endsWith('/historico')?json({registros:[{id:mensagem,conversaId:a,autor:'humano',autorId:'origem:usuario-ficticio',autorNome:'Autoria histórica conferida',conteudo:'Resposta do histórico',tipo:'text',estado:'aceito',criadaEm:em,anexoId:null,citadaId:null}],proxima:null,conversa:conversa(a,'Conversa A fictícia')}):undefined);render(<ChatOperacao cliente={cliente}/>);await abrir();expect(screen.getByText(/Autoria histórica conferida/)).toBeTruthy();
});

it('pausa e devolução à Donatella usam revisão do servidor sem ativar envio ou modo global',async()=>{
 let estado='humano',versao=1;const {cliente,buscar}=fixture((u,o)=>u.pathname.endsWith('/historico')?json({registros:[],proxima:null,conversa:{...conversa(a,'Conversa A fictícia'),estado,versao}}):u.pathname.endsWith('/acao')?(()=>{const p=JSON.parse(String(o?.body));expect(p.versao).toBe(versao);estado=p.acao==='pausar'?'pausado':'ia';versao++;return json({conversa:{...conversa(a,'Conversa A fictícia'),estado,versao}});})():undefined);
 render(<ChatOperacao cliente={cliente}/>);await abrir();fireEvent.click(screen.getByRole('button',{name:'Pausar atendimento'}));await waitFor(()=>expect(screen.getByRole('button',{name:'Pausar atendimento'})).toHaveProperty('disabled',true));expect(screen.getByRole('textbox',{name:'Mensagem'})).toBeTruthy();fireEvent.click(screen.getByRole('button',{name:'Devolver à Donatella'}));await waitFor(()=>expect(screen.getByRole('button',{name:'Devolver à Donatella'})).toHaveProperty('disabled',true));expect(buscar.mock.calls.filter(([u])=>String(u).endsWith('/acao')).map(([,o])=>JSON.parse(String(o?.body)).acao)).toEqual(['pausar','ia']);expect(buscar.mock.calls.some(([u,o])=>o?.method==='POST'&&!String(u).endsWith('/acao')&&!String(u).endsWith('/abertura'))).toBe(false);
});

it('devolução à IA exige editar IA e histórico protegido impede pausa na interface',async()=>{
 const {cliente}=fixture(u=>u.pathname.endsWith('/sessao')?json({usuario:{id:'usuario-ficticio',nome:'Pessoa de teste',perfilId:'perfil-ficticio',permissoes:['consultar','atender','mensagens.visualizar','mensagens.adicionar']},csrf:'csrf-ficticio',modo:'homologacao',escritasReais:false}):undefined);const primeiro=render(<ChatOperacao cliente={cliente}/>);await abrir();expect(screen.getByRole('button',{name:'Devolver à Donatella'})).toHaveProperty('disabled',true);primeiro.unmount();
 const protegido=fixture(u=>u.pathname.endsWith('/historico')?json({registros:[],proxima:null,conversa:conversa(a,'Conversa A fictícia',false)}):undefined);render(<ChatOperacao cliente={protegido.cliente}/>);fireEvent.click(await within(await screen.findByRole('region',{name:'Lista de conversas'})).findByRole('button',{name:/Conversa A fictícia/}));await screen.findByText(/Histórico real protegido/);expect(screen.getByRole('button',{name:'Pausar atendimento'})).toHaveProperty('disabled',true);expect(screen.getByRole('button',{name:'Devolver à Donatella'})).toHaveProperty('disabled',true);
});

it('pausa negada pelo servidor não apresenta atualização gravada',async()=>{
 const {cliente}=fixture(u=>u.pathname.endsWith('/acao')?json({erro:'OPERACAO_ACESSO_NEGADO'},403):undefined);render(<ChatOperacao cliente={cliente}/>);await abrir();fireEvent.click(screen.getByRole('button',{name:'Pausar atendimento'}));expect(await screen.findByText('Sua conta não tem permissão para esta ação.')).toBeTruthy();expect(screen.queryByText('Alteração registrada no servidor.')).toBeNull();
});

it('edição preserva mais de seis etiquetas e recusa excedentes sem truncamento silencioso',async()=>{
 const tags=Array.from({length:8},(_,i)=>'Etiqueta '+(i+1)),{cliente,buscar}=fixture(u=>u.pathname.endsWith('/historico')?json({registros:[],proxima:null,conversa:{...conversa(a,'Conversa A fictícia'),tags}}):undefined);render(<ChatOperacao cliente={cliente}/>);await abrir();fireEvent.click(screen.getByRole('button',{name:'Editar etiquetas'}));const campo=screen.getByRole('textbox',{name:'Etiquetas separadas por vírgula'}),salvar=screen.getByRole('button',{name:'Salvar'});expect(campo).toHaveProperty('value',tags.join(', '));fireEvent.change(campo,{target:{value:Array.from({length:31},(_,i)=>'E'+i).join(', ')}});expect(salvar).toHaveProperty('disabled',true);fireEvent.change(campo,{target:{value:'E'.repeat(61)}});expect(salvar).toHaveProperty('disabled',true);expect(buscar.mock.calls.some(([u])=>String(u).endsWith('/acao'))).toBe(false);fireEvent.change(campo,{target:{value:tags.join(', ')}});fireEvent.click(salvar);await waitFor(()=>expect(buscar.mock.calls.some(([u,o])=>String(u).endsWith('/acao')&&JSON.parse(String(o?.body)).tags.length===8)).toBe(true));
});

it('páginas anteriores ficam estáveis durante atualização e retorno às recentes é explícito',async()=>{
 let nova=false,pedidos=0;const registro=(id:string,conteudo:string)=>({id,conversaId:a,autor:'cliente',autorId:null,conteudo,tipo:'text',estado:'recebido',criadaEm:em,anexoId:null,citadaId:null});const {cliente}=fixture(u=>{if(!u.pathname.endsWith('/historico'))return;pedidos++;const antiga=u.searchParams.has('antes');return json({registros:[antiga?registro(contato,'Página antiga preservada'):registro(nova?b:mensagem,nova?'Mensagem recente nova':'Mensagem recente inicial')],proxima:antiga?null:{antes:em,id:mensagem},conversa:conversa(a,'Conversa A fictícia')});});render(<ChatOperacao cliente={cliente}/>);await abrir();fireEvent.click(screen.getByRole('button',{name:'Carregar mensagens anteriores'}));await screen.findByText('Página antiga preservada');nova=true;const antes=pedidos;window.dispatchEvent(new Event('online'));await waitFor(()=>expect(pedidos).toBeGreaterThan(antes));expect(screen.getByText('Página antiga preservada')).toBeTruthy();expect(screen.queryByText('Mensagem recente nova')).toBeNull();fireEvent.click(screen.getByRole('button',{name:'Ver mensagens recentes'}));await screen.findByText('Mensagem recente nova');expect(screen.queryByText('Página antiga preservada')).toBeNull();
});

it('mensagem da automação de pedido preserva autoria de serviço sem inventar atendente humano',async()=>{
 const {cliente}=fixture(u=>u.pathname.endsWith('/historico')?json({registros:[{id:mensagem,conversaId:a,autor:'automacao',autorId:'service:donatella-woocommerce',conteudo:'Notificação de pedido fictício',tipo:'text',estado:'aceito',criadaEm:em,anexoId:null,citadaId:null}],proxima:null,conversa:conversa(a,'Conversa A fictícia')}):undefined);render(<ChatOperacao cliente={cliente}/>);await abrir();expect(screen.getByText('Automação de pedido')).toBeTruthy();expect(screen.getByText('Notificação de pedido fictício')).toBeTruthy();expect(screen.queryByText(/Atendente humano/)).toBeNull();
});

it('acompanhamento usa o timer real por contrato, salva explicitamente e protege o intervalo numérico',async()=>{
 history.replaceState(null,'','/operacao/automacoes');const {cliente,buscar}=fixture(u=>u.pathname.endsWith('/agente/followup/configurar')?json({gravada:true}):undefined);render(<ChatOperacao cliente={cliente} telaInicial="automacoes"/>);const campo=await screen.findByRole('textbox',{name:'Intervalo em minutos'});fireEvent.change(campo,{target:{value:'abc'}});expect(campo).toHaveProperty('value','60');fireEvent.change(campo,{target:{value:'30'}});fireEvent.click(screen.getByRole('checkbox',{name:'Acompanhamento habilitado'}));fireEvent.blur(campo);expect(buscar.mock.calls.some(([u])=>String(u).endsWith('/agente/followup/configurar'))).toBe(false);fireEvent.click(screen.getByRole('button',{name:'Salvar acompanhamento'}));await waitFor(()=>expect(buscar.mock.calls.some(([u,o])=>String(u).endsWith('/agente/followup/configurar')&&JSON.parse(String(o?.body)).conteudo.minutos===30&&JSON.parse(String(o?.body)).conteudo.habilitado===true)).toBe(true));expect(screen.queryByRole('checkbox',{name:'Automações internas habilitadas neste escopo'})).toBeNull();
});

it('mostra o nome registrado da agente com indicador de IA, sem rotular a mensagem humana como agente',async()=>{
 const registros=[{id:mensagem,conversaId:a,autor:'ia',autorId:'agente-ficticia',autorNome:'Agente fictícia',conteudo:'Resposta isolada da IA',tipo:'text',estado:'recebido',criadaEm:em,anexoId:null,citadaId:null},{id:contato,conversaId:a,autor:'humano',autorId:'usuario-ficticio',autorNome:null,conteudo:'Resposta humana isolada',tipo:'text',estado:'aceito_simulado',criadaEm:em,anexoId:null,citadaId:null}];
 const {cliente}=fixture(u=>u.pathname.endsWith('/historico')?json({registros,proxima:null,conversa:conversa(a,'Conversa A fictícia')}):undefined);
 render(<ChatOperacao cliente={cliente}/>);await abrir();const ia=screen.getByText('Resposta isolada da IA').closest('article')!,humano=screen.getByText('Resposta humana isolada').closest('article')!;
 expect(within(ia).getByText('Agente fictícia',{exact:true})).toBeTruthy();expect(within(ia).getByRole('img',{name:'Resposta da IA'})).toBeTruthy();expect(within(humano).getByText('Pessoa de teste',{exact:true})).toBeTruthy();expect(within(humano).queryByRole('img',{name:'Resposta da IA'})).toBeNull();expect(humano.classList.contains('agente-ia')).toBe(false);
});

it('controle de som fica ao lado de Contatos e toca somente em nova mensagem recebida',async()=>{
 const oscilador={frequency:{setValueAtTime:vi.fn()},connect:vi.fn(),disconnect:vi.fn(),start:vi.fn(),stop:vi.fn()},volume={gain:{setValueAtTime:vi.fn(),linearRampToValueAtTime:vi.fn()},connect:vi.fn(),disconnect:vi.fn()};const tocar=vi.fn(()=>oscilador);
 class AudioFixture{state='running';currentTime=20;destination={};createOscillator=tocar;createGain=()=>volume;resume=async()=>{};suspend=async()=>{};close=async()=>{};}
 vi.stubGlobal('AudioContext',AudioFixture);localStorage.clear();let notificar:(nova?:boolean)=>void=()=>{};const {cliente}=fixture();vi.spyOn(cliente,'observarChat').mockImplementation(f=>{notificar=f;return()=>{};});
 try{render(<ChatOperacao cliente={cliente}/>);const botao=await screen.findByRole('button',{name:'Ativar som de novas mensagens'});const contatos=screen.getByRole('tab',{name:'Contatos'});expect(botao.closest('.chat-navegacao-abas')?.contains(contatos)).toBe(true);expect(botao.closest('[role=tablist]')).toBeNull();await waitFor(()=>expect(cliente.observarChat).toHaveBeenCalled());fireEvent.click(botao);expect(screen.getByRole('button',{name:'Desativar som de novas mensagens'}).getAttribute('aria-pressed')).toBe('true');
 notificar(false);expect(tocar).not.toHaveBeenCalled();notificar(true);expect(tocar).toHaveBeenCalledOnce();fireEvent.click(screen.getByRole('button',{name:'Desativar som de novas mensagens'}));notificar(true);expect(tocar).toHaveBeenCalledOnce();
 }finally{cleanup();localStorage.clear();vi.unstubAllGlobals();}
});
