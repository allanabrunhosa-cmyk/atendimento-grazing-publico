import {describe,expect,it,vi} from 'vitest';
vi.mock('server-only',()=>({}));
import {IDENTIDADE_DISPAROS,NUMERO_META_DESCONHECIDO,capacidadeDiaDisparo,horarioDisparoPermitido,imagemExemploModeloDisparo,lerNumeroMetaDisparo,limiteMetaDisparo,motivoPausaAutomaticaDisparo,qualidadeMetaDisparo} from '../../src/lib/atendimento/operacao-disparos-envio';
import {REGRAS_DISPARO_PADRAO,capacidadeHojeDisparo,motivoPausaDisparo,pedidoSaidaDisparo,primeiroNomeDisparo,valorVariavelDisparo} from '../../src/lib/atendimento/operacao-disparos';
import {componentesModeloOperacao,modeloComImagemOperacao,modeloTextoSuportadoOperacao,variaveisModeloOperacao} from '../../src/lib/atendimento/operacao-modelos';
import {automacaoEnvioPermitida} from '../../src/lib/atendimento/operacao-envio';
import {conferirEnvioChat,escritaChatPermitida} from '../../src/lib/atendimento/operacao-chat-minimo';
import {IDENTIDADE_AUTOMACAO_WOO} from '../../src/lib/atendimento/operacao-woocommerce-automacoes';
import {AUTOR_DISPAROS_OPERACAO,conversaSoDisparoSQL} from '../../src/lib/atendimento/operacao-repositorio-pg';
import type {IdentidadeOperacao} from '../../src/lib/atendimento/operacao-tipos';

const resposta=(v:unknown,status=200)=>new Response(JSON.stringify(v),{status,headers:{'content-type':'application/json'}});
/** Template como o natal: imagem no cabeçalho, nome no corpo e o botão de sair. Endereço de exemplo. */
const NATAL=[
 {type:'HEADER',format:'IMAGE',example:{header_handle:['https://scontent.whatsapp.net/v/exemplo.jpg']}},
 {type:'BODY',text:'Oi {{1}}! O Natal está chegando.',example:{body_text:[['Maria']]}},
 {type:'BUTTONS',buttons:[{type:'QUICK_REPLY',text:'Parar promoções'}]},
];

describe('número na Meta',()=>{
 it('lê a qualidade e o nível do limite',()=>{
  expect(['GREEN','YELLOW','RED','NA',undefined].map(qualidadeMetaDisparo)).toEqual(['alta','media','baixa','desconhecida','desconhecida']);
  expect(limiteMetaDisparo('TIER_250')).toEqual({limiteDia:250,limiteConhecido:true});
  expect(limiteMetaDisparo('TIER_2K')).toEqual({limiteDia:2000,limiteConhecido:true});
  expect(limiteMetaDisparo('TIER_100K')).toEqual({limiteDia:100000,limiteConhecido:true});
  expect(limiteMetaDisparo('TIER_UNLIMITED')).toEqual({limiteDia:null,limiteConhecido:true});
  for(const v of ['TIER_0','2K',null,42])expect(limiteMetaDisparo(v)).toEqual({limiteDia:null,limiteConhecido:false});
 });
 it('fica 20% abaixo do limite e, sem limite informado, usa o menor da Meta',()=>{
  expect(capacidadeDiaDisparo(NUMERO_META_DESCONHECIDO)).toBe(200);
  expect(capacidadeHojeDisparo(null)).toBe(200);
  expect(capacidadeDiaDisparo({...NUMERO_META_DESCONHECIDO,limiteConhecido:true,limiteDia:2000})).toBe(1600);
  expect(capacidadeDiaDisparo({...NUMERO_META_DESCONHECIDO,limiteConhecido:true,limiteDia:null})).toBe(Number.POSITIVE_INFINITY);
 });
 it('tenta o campo novo do limite e usa o antigo quando a versão da API não o conhece',async()=>{
  const urls:string[]=[];
  const fetcher=vi.fn(async(u:string|URL|Request)=>{urls.push(String(u));return urls.length===1?resposta({error:{code:100,message:'campo desconhecido'}},400):resposta({quality_rating:'YELLOW',messaging_limit_tier:'TIER_2K'});});
  const n=await lerNumeroMetaDisparo({token:'token-ficticio',numeroId:'1234567',versao:'v21.0'},fetcher as unknown as typeof fetch,new Date('2026-12-09T12:00:00Z'));
  expect(n).toEqual({qualidade:'media',limiteDia:2000,limiteConhecido:true,conferidoEm:'2026-12-09T12:00:00.000Z'});
  expect(urls[0]).toContain('whatsapp_business_manager_messaging_limit');expect(urls[1]).toContain('messaging_limit_tier');
 });
 it('token recusado não vira nova tentativa com outros campos',async()=>{
  const fetcher=vi.fn(async()=>resposta({error:{code:190,message:'token vencido'}},401));
  await expect(lerNumeroMetaDisparo({token:'token-ficticio',numeroId:'1234567',versao:'v21.0'},fetcher as unknown as typeof fetch)).rejects.toThrow();
  expect(fetcher).toHaveBeenCalledTimes(1);
  await expect(lerNumeroMetaDisparo({token:'',numeroId:'1234567',versao:'v21.0'},fetcher as unknown as typeof fetch)).rejects.toThrow('DISPARO_META_CONFIGURACAO');
 });
});

describe('horário e pausa',()=>{
 const regras={dias:'seg_sab' as const,inicio:9,fim:20};
 it('segue o relógio de São Paulo, com o fim exclusivo',()=>{
  // 07/12/2026 é segunda-feira; São Paulo está em UTC-3.
  expect(horarioDisparoPermitido(regras,new Date('2026-12-07T11:59:00Z'))).toBe(false);
  expect(horarioDisparoPermitido(regras,new Date('2026-12-07T12:00:00Z'))).toBe(true);
  expect(horarioDisparoPermitido(regras,new Date('2026-12-07T22:59:00Z'))).toBe(true);
  expect(horarioDisparoPermitido(regras,new Date('2026-12-07T23:00:00Z'))).toBe(false);
  expect(horarioDisparoPermitido(regras,new Date('2026-12-05T15:00:00Z'))).toBe(true);
  expect(horarioDisparoPermitido({...regras,dias:'seg_sex'},new Date('2026-12-05T15:00:00Z'))).toBe(false);
  expect(horarioDisparoPermitido(regras,new Date('2026-12-06T15:00:00Z'))).toBe(false);
  expect(horarioDisparoPermitido({...regras,dias:'todos'},new Date('2026-12-06T15:00:00Z'))).toBe(true);
 });
 it('pausa por erro da Meta que vale para a campanha, queda de qualidade, falhas e saídas',()=>{
  const r={pausarFalhasPct:10,pausarDescadastroPct:3,pausarQualidade:true},zero={tentados:0,falhas:0,entregues:0,descadastros:0,fatais:[] as string[]},alta={agora:'alta' as const,inicio:'alta' as const};
  expect(motivoPausaAutomaticaDisparo(r,{...zero,fatais:['131031','130429']},alta)).toBe('META_130429');
  expect(motivoPausaAutomaticaDisparo(r,zero,{agora:'media',inicio:'alta'})).toBe('QUALIDADE_CAIU');
  expect(motivoPausaAutomaticaDisparo(r,zero,{agora:'baixa',inicio:null})).toBe('QUALIDADE_CAIU');
  expect(motivoPausaAutomaticaDisparo(r,zero,{agora:'media',inicio:'desconhecida'})).toBeNull();
  expect(motivoPausaAutomaticaDisparo({...r,pausarQualidade:false},zero,{agora:'baixa',inicio:'alta'})).toBeNull();
  expect(motivoPausaAutomaticaDisparo(r,{...zero,tentados:19,falhas:19},alta)).toBeNull();
  expect(motivoPausaAutomaticaDisparo(r,{...zero,tentados:20,falhas:2},alta)).toBe('FALHAS_ACIMA');
  expect(motivoPausaAutomaticaDisparo(r,{...zero,tentados:20,falhas:1},alta)).toBeNull();
  expect(motivoPausaAutomaticaDisparo(r,{...zero,entregues:29,descadastros:29},alta)).toBeNull();
  expect(motivoPausaAutomaticaDisparo(r,{...zero,entregues:30,descadastros:1},alta)).toBe('DESCADASTROS_ACIMA');
 });
 it('explica a pausa na tela',()=>{
  expect(motivoPausaDisparo('QUALIDADE_CAIU')).toMatch(/qualidade do número caiu/);
  expect(motivoPausaDisparo('META_131031')).toMatch(/código 131031/);
  expect(motivoPausaDisparo('FILA_RECUSOU')).toMatch(/Chat recusou/);
  expect(motivoPausaDisparo('OUTRO')).toBe('Parou sozinha (OUTRO).');
 });
});

describe('texto do contato',()=>{
 it('pedido de saída é a mensagem inteira, sem acento nem pontuação',()=>{
  const p=REGRAS_DISPARO_PADRAO.palavras;
  for(const t of ['Sair','SAIR!','  nao quero mais ','Não quero mais.','Pare de mandar'])expect(pedidoSaidaDisparo(t,p)).toBe(true);
  for(const t of ['quero sair da lista','Como faço para parar a assinatura?','','👍'])expect(pedidoSaidaDisparo(t,p)).toBe(false);
 });
 it('primeiro nome com acento não parece empresa',()=>{
  expect(primeiroNomeDisparo('ELOÍSA SANTOS')).toBe('Eloísa');
  expect(primeiroNomeDisparo('maísa')).toBe('Maísa');
  expect(primeiroNomeDisparo('Amélia Souza')).toBe('Amélia');
  expect(primeiroNomeDisparo('Simone')).toBe('Simone');
  for(const v of ['Padaria Sá LTDA','Comercial ME','Lojas S/A','joao123','ana@exemplo.invalid',''])expect(primeiroNomeDisparo(v)).toBe('');
  expect(valorVariavelDisparo('primeiro_nome','')).toBe('tudo bem');
  expect(valorVariavelDisparo('texto_fixo','Maria')).toBe('tudo bem');
 });
});

describe('template com imagem',()=>{
 it('só a Central de Disparos envia imagem no cabeçalho, e sempre com a mídia',()=>{
  expect(modeloTextoSuportadoOperacao(NATAL)).toBe(false);
  expect(modeloTextoSuportadoOperacao(NATAL,{imagem:true})).toBe(true);
  expect(modeloComImagemOperacao(NATAL)).toBe(true);
  expect(variaveisModeloOperacao(NATAL,{imagem:true})).toHaveLength(1);
  expect(componentesModeloOperacao(NATAL,['Maria'])).toBeNull();
  expect(componentesModeloOperacao(NATAL,['Maria'],'abc')).toBeNull();
  const c=componentesModeloOperacao(NATAL,['Maria'],'1234567');
  expect(c).toContainEqual({type:'header',parameters:[{type:'image',image:{id:'1234567'}}]});
  expect(JSON.stringify(c)).toContain('"text":"Maria"');
 });
 it('baixa a imagem aprovada só dos servidores da Meta',()=>{
  expect(imagemExemploModeloDisparo(NATAL)).toBe('https://scontent.whatsapp.net/v/exemplo.jpg');
  const com=(url:string)=>[{...NATAL[0],example:{header_handle:[url]}}];
  for(const url of ['http://scontent.whatsapp.net/x.jpg','https://exemplo.invalid/x.jpg','https://whatsapp.net.exemplo.invalid/x.jpg','https://u:s@scontent.whatsapp.net/x.jpg'])expect(imagemExemploModeloDisparo(com(url))).toBeNull();
  expect(imagemExemploModeloDisparo(com('https://lookaside.fbsbx.com/x.jpg'))).toBe('https://lookaside.fbsbx.com/x.jpg');
 });
});

describe('portas do envio',()=>{
 const usuario:IdentidadeOperacao={id:'fixture',nome:'Fixture',perfilId:'fixture',sessaoVersao:1,permissoes:[],tipo:'usuario'};
 it('a identidade dos disparos envia só template e texto; a dos pedidos, só template',()=>{
  expect(automacaoEnvioPermitida(IDENTIDADE_DISPAROS,'template')).toBe(true);
  expect(automacaoEnvioPermitida(IDENTIDADE_DISPAROS,'text')).toBe(true);
  expect(automacaoEnvioPermitida(IDENTIDADE_DISPAROS,'image')).toBe(false);
  expect(automacaoEnvioPermitida(IDENTIDADE_AUTOMACAO_WOO,'text')).toBe(false);
  expect(automacaoEnvioPermitida(usuario,'template')).toBe(false);
  expect(automacaoEnvioPermitida({...IDENTIDADE_DISPAROS,tipo:'usuario'},'template')).toBe(false);
 });
 it('no modo do chat humano, os disparos só saem com disparos.envio ligado',()=>{
  const escopo={escopoOperacional:'chat_humano' as const,corteMinimoChat:{fase:'humano'} as never};
  expect(()=>conferirEnvioChat({...escopo,disparosEnvio:true},'automacao','5511900001234',IDENTIDADE_DISPAROS)).not.toThrow();
  expect(()=>conferirEnvioChat(escopo,'automacao','5511900001234',IDENTIDADE_DISPAROS)).toThrow('CHAT_ENVIO_RECUSADO');
  expect(()=>conferirEnvioChat({...escopo,disparosEnvio:true},'automacao','5511900001234',IDENTIDADE_AUTOMACAO_WOO)).toThrow('CHAT_ENVIO_RECUSADO');
  expect(escritaChatPermitida('/disparos/campanha/enviar',{})).toBe(true);
  expect(escritaChatPermitida('/disparos/campanha/editar',{})).toBe(true);
 });
});

describe('lista do Chat',()=>{
 it('esconde a conversa aberta pelo disparo pelo mesmo autor que o envio usa',()=>{
  expect(AUTOR_DISPAROS_OPERACAO).toBe(IDENTIDADE_DISPAROS.id);
  expect(conversaSoDisparoSQL).toContain(`m.autor_id='${IDENTIDADE_DISPAROS.id}'`);
  // Reação e mensagem que a Meta não mostra não contam como resposta.
  expect(conversaSoDisparoSQL).toMatch(/'reaction','meta_nao_suportada'/);
 });
});
