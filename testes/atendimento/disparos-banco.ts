import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {Pool} from 'pg';
import {RepositorioOperacaoPg} from '../../src/lib/atendimento/operacao-repositorio-pg';
import {ServicoDisparosOperacao,CHAVE_REGRAS_DISPARO} from '../../src/lib/atendimento/operacao-disparos-servidor';
import {REGRAS_DISPARO_PADRAO,type ListaDisparo,type RegrasDisparo} from '../../src/lib/atendimento/operacao-disparos';
import type {AcaoOperacao,IdentidadeOperacao} from '../../src/lib/atendimento/operacao-tipos';

// Prova da Central de Disparos no banco fictício: conferência da lista contra a base,
// rascunho guardado, regras versionadas e envio recusado. Todos os telefones são fictícios.
const url=new URL(process.env.OPERACAO_BANCO_TESTE??'');
if(url.protocol!=='postgresql:'||url.pathname!=='/donatella_ensaio_operacao'||!['127.0.0.1','localhost'].includes(url.hostname))throw Error('ENSAIO_ISOLADO_EXIGIDO');
const pool=new Pool({connectionString:url.href,max:6}),direitos=new Set<AcaoOperacao>(['configuracao.visualizar','configurar']);
const ana:IdentidadeOperacao={id:'fixture-disparos-ana',nome:'Ana Fictícia',perfilId:'fixture',sessaoVersao:1,permissoes:[],tipo:'usuario'};
let assercoes=0,enviosExternos=0;
globalThis.fetch=async()=>{enviosExternos++;throw Error('ENVIO_EXTERNO_PROIBIDO');};
const repo=new RepositorioOperacaoPg(pool,async(i,a)=>i.id===ana.id&&direitos.has(a),()=>'homologacao','/tmp/disparos-ficticios');
const disparos=new ServicoDisparosOperacao({repo,numero:()=>'+55 00 0000-0000'});
const igual=(a:unknown,b:unknown)=>{assert.deepEqual(a,b);assercoes++;},recusar=async(f:()=>Promise<unknown>,codigo:string)=>{await assert.rejects(f,new RegExp(codigo));assercoes++;};
const q=(sql:string,v:unknown[]=[])=>pool.query(sql,v);
const um=async(sql:string,v:unknown[]=[])=>(await q(sql,v)).rows[0];
const efeitos=async()=>um("SELECT (SELECT count(*) FROM atendimento_operacao.intencao)::int intencoes,(SELECT count(*) FROM atendimento_operacao.mensagem)::int mensagens,(SELECT count(*) FROM atendimento_operacao.timer)::int timers");

/** Telefone fictício número n: 55 11 9 6000 00nn. */
const tel=(n:number)=>'551196000'+String(n).padStart(4,'0'),sem9=(t:string)=>t.slice(0,4)+t.slice(5);
async function contato(n:number,telefone=tel(n)){const id=randomUUID();await q('INSERT INTO atendimento_operacao.contato(id,nome,telefone) VALUES($1,$2,$3)',[id,'Contato fictício '+n,telefone]);return id;}
async function conversa(contatoId:string,estado:string,ultima:string,ficticia=false){const id=randomUUID();await q(`INSERT INTO atendimento_operacao.conversa(id,contato_id,estado,ultima_mensagem_em,ultima_cliente_em,ficticia) VALUES($1,$2,$3,now()-$4::interval,now()-$4::interval,$5)`,[id,contatoId,estado,ultima,ficticia]);return id;}
const etapa=async(chave:string)=>(await um('SELECT id FROM atendimento_operacao.etapa WHERE chave=$1',[chave])).id as string;
async function negocio(chave:string,p:{telefone?:string|null;contatoId?:string|null;entrega?:string|null;pedido?:string|null}){await q(`INSERT INTO atendimento_operacao.negocio(id,titulo,etapa_id,contato_id,cliente,entrega_em,pedido_externo_id) VALUES($1,'Card fictício',$2,$3,$4::jsonb,(now() AT TIME ZONE 'America/Sao_Paulo')::date+$5::int,$6)`,
 [randomUUID(),await etapa(chave),p.contatoId??null,p.telefone===undefined?null:JSON.stringify({nome:'Cliente fictício',telefone:p.telefone,email:null,empresa:null,cnpj:null}),p.entrega===undefined||p.entrega===null?null:Number(p.entrega),p.pedido??null]);}

try{
 const antes=await efeitos();
 // Base vazia: regras padrão na versão 0, sem campanhas nem descadastros, envio desligado.
 let painel=await disparos.painel(ana);
 igual(painel.envio,false);igual(painel.versaoRegras,0);igual(painel.regras,REGRAS_DISPARO_PADRAO);igual(painel.campanhas,[]);igual(painel.descadastros,{total:0,registros:[]});
 igual(painel.numero,{nome:'Donatella',telefone:'+55 00 0000-0000',qualidade:'desconhecida',limiteDia:null,usadosHoje:0});

 // Templates: só marketing aprovado aparece; imagem, link e "Parar promoções" são lidos.
 const componentes=[{type:'HEADER',format:'IMAGE',example:{header_handle:['x']}},{type:'BODY',text:'Oi {{1}}! A agenda de fim de ano abriu.'},{type:'BUTTONS',buttons:[{type:'URL',text:'Ver cardápio',url:'https://exemplo.invalid/{{1}}'},{type:'QUICK_REPLY',text:'Parar promoções'}]}];
 await q("INSERT INTO atendimento_operacao.modelo(id,nome,idioma,estado,componentes,categoria) VALUES('m-mkt','fim_de_ano_ficticio','pt_BR','APPROVED',$1::jsonb,'MARKETING'),('m-util','pedido_ficticio','pt_BR','APPROVED','[{\"type\":\"BODY\",\"text\":\"Pedido {{1}}\"}]','UTILITY'),('m-pend','pendente_ficticio','pt_BR','PENDING',$1::jsonb,'MARKETING'),('m-duas','duas_variaveis','pt_BR','APPROVED','[{\"type\":\"BODY\",\"text\":\"Oi {{1}}, pedido {{2}}\"}]','MARKETING')",[JSON.stringify(componentes)]);
 painel=await disparos.painel(ana);
 igual(painel.modelos.map(m=>m.id),['m-duas','m-mkt']);
 igual(painel.modelos.find(m=>m.id==='m-mkt'),{id:'m-mkt',nome:'fim_de_ano_ficticio',categoria:'MARKETING',imagem:true,corpo:'Oi {{1}}! A agenda de fim de ano abriu.',botoes:[{tipo:'url',texto:'Ver cardápio'},{tipo:'parar',texto:'Parar promoções'}],variaveis:1});

 // Base fictícia: um motivo por contato. L é descadastrado e tem orçamento: conta uma vez, como descadastrado.
 const campanhaAntiga=randomUUID();
 await q("INSERT INTO atendimento_operacao.disparo_campanha(id,nome,situacao,modelo_id,modelo_nome,variavel,quem_responde,ritmo,lista_nome,linhas,criada_por,criada_por_nome) VALUES($1,'Antiga fictícia','concluida','m-mkt','fim_de_ano_ficticio','primeiro_nome','donatella',30,'antiga.csv',1,$2,'Ana Fictícia')",[campanhaAntiga,ana.id]);
 await q("INSERT INTO atendimento_operacao.disparo_contato(campanha_id,chave,posicao,telefone,nome,situacao,enviado_em) VALUES($1,$2,0,$3,'','entregue',now()-interval '1 day')",[campanhaAntiga,sem9(tel(12)),tel(12)]);
 for(const n of [1,15])await q("INSERT INTO atendimento_operacao.disparo_descadastro(chave,id,telefone,nome,como,detalhe) VALUES($1,$2,$3,'Fictício','botao','')",[sem9(tel(n)),randomUUID(),tel(n)]);
 await q("INSERT INTO atendimento_operacao.configuracao(chave,conteudo) VALUES('chamados_humano',$1::jsonb) ON CONFLICT(chave) DO UPDATE SET conteudo=EXCLUDED.conteudo",[JSON.stringify({habilitado:false,modeloNome:'',telefones:{comercial:tel(3),suporte:'',gestor:''}})]);
 await conversa(await contato(4,sem9(tel(4))),'humano','1 hour');
 await conversa(await contato(5),'humano','5 days');
 const conversaE=await conversa(await contato(6),'ia','10 minutes');
 // O chamado depende de caso e tarefa da Donatella; a prova grava só a linha, sem as chaves estrangeiras.
 const c=await pool.connect();try{await c.query("SET session_replication_role=replica");await c.query("INSERT INTO atendimento_operacao.chamado_humano(id,empresa_id,conversa_id,caso_id,tarefa_id,equipe,motivo,resumo) VALUES($1,'grazing',$2,$3,$4,'comercial','PEDIDO_ESPECIAL','Resumo fictício')",[randomUUID(),conversaE,randomUUID(),randomUUID()]);}finally{await c.query('RESET session_replication_role');c.release();}
 await negocio('pago',{telefone:tel(7),entrega:'0'});
 await negocio('pago',{telefone:tel(8),entrega:'-10'});
 await q("INSERT INTO atendimento_operacao.woo_pedido(empresa_id,external_id,status,conteudo) VALUES('grazing','9001','processing',$1::jsonb),('grazing','9002','processing',$2::jsonb)",[JSON.stringify({id:9001,status:'processing',billing:{first_name:'Fictício',phone:'(11) 96000-0009',country:'BR'}}),JSON.stringify({id:9002,status:'processing',billing:{first_name:'Fictício',phone:'(11) 96000-0010',country:'BR'}})]);
 await negocio('entregue',{telefone:tel(10),pedido:'9002'});
 await negocio('orcamento',{telefone:null,contatoId:await contato(11)});
 await negocio('orcamento',{telefone:tel(15)});
 await conversa(await contato(13),'humano','1 hour',true);

 const contatos=[1,2,3,4,5,6,7,8,9,10,11,12,13,14,15].map(n=>({telefone:n===7?sem9(tel(n)):tel(n),nome:n===14?'':'Nome'+n}));
 const lista:ListaDisparo={nome:'base-ficticia.csv',contatos,invalidos:3,repetidos:1};
 const regras:RegrasDisparo={...REGRAS_DISPARO_PADRAO,numerosEquipe:[tel(2)],palavras:[' Parar ','SAIR','parar']};
 const r1=await disparos.salvarRegras(ana,{regras,versao:0,idempotencia:randomUUID()});igual(r1,{versao:1});
 painel=await disparos.painel(ana);igual(painel.versaoRegras,1);igual(painel.regras.palavras,['parar','sair']);igual(painel.regras.numerosEquipe,[tel(2)]);

 let conf=await disparos.conferir(ana,{lista});
 igual(conf.linhas,19);igual(conf.recebem,5);
 igual(conf.exclusoes,[{motivo:'telefone_invalido',quantidade:3},{motivo:'repetido',quantidade:1},{motivo:'descadastrado',quantidade:2},{motivo:'equipe_interna',quantidade:2},{motivo:'atendimento_humano',quantidade:2},{motivo:'pedido_andamento',quantidade:2},{motivo:'orcamento_aberto',quantidade:1},{motivo:'recebeu_recente',quantidade:1}]);
 igual(conf.fora.map(f=>[f.nome,f.motivo]),[['Nome1','descadastrado'],['Nome2','equipe_interna'],['Nome3','equipe_interna'],['Nome4','atendimento_humano'],['Nome6','atendimento_humano'],['Nome7','pedido_andamento'],['Nome9','pedido_andamento'],['Nome11','orcamento_aberto'],['Nome12','recebeu_recente'],['Nome15','descadastrado']]);
 igual(conf.fora[0].telefone,'(11) 96000-0001');

 // Regras desligadas deixam o contato voltar; descadastro e quem recebeu há pouco continuam fora.
 const r2=await disparos.salvarRegras(ana,{regras:{...regras,excluirPedidoAndamento:false,excluirAtendimentoHumano:false,excluirEquipeInterna:false,excluirOrcamentoAberto:false},versao:1,idempotencia:randomUUID()});igual(r2,{versao:2});
 conf=await disparos.conferir(ana,{lista});igual(conf.recebem,12);igual(conf.exclusoes.map(x=>x.motivo),['telefone_invalido','repetido','descadastrado','recebeu_recente']);
 await recusar(()=>disparos.salvarRegras(ana,{regras,versao:1,idempotencia:randomUUID()}),'DISPARO_REGRAS_CONFLITO');
 await recusar(()=>disparos.salvarRegras(ana,{regras:{...regras,fim:8},versao:2,idempotencia:randomUUID()}),'DISPARO_REGRAS_INVALIDAS');
 await recusar(()=>disparos.salvarRegras(ana,{regras:{...regras,numerosEquipe:['123']},versao:2,idempotencia:randomUUID()}),'DISPARO_REGRAS_INVALIDAS');
 await recusar(()=>disparos.salvarRegras(ana,{regras:{...regras,extra:true},versao:2,idempotencia:randomUUID()}),'DISPARO_REGRAS_INVALIDAS');
 igual(await disparos.salvarRegras(ana,{regras,versao:2,idempotencia:randomUUID()}),{versao:3});

 // Lista malformada é recusada antes de olhar a base.
 for(const ruim of [{...lista,contatos:[]},{...lista,contatos:[{telefone:'5511887654321',nome:''}]},{...lista,contatos:[{telefone:'+5511960000001',nome:''}]},{...lista,contatos:[contatos[0],contatos[0]]},{...lista,contatos:[{telefone:tel(1),nome:'x'.repeat(31)}]},{...lista,extra:1}])
  await recusar(()=>disparos.conferir(ana,{lista:ruim}),'DISPARO_LISTA_INVALIDA');

 // Rascunho: quem recebe fica guardado na ordem da lista, com as contas por motivo.
 const id=randomUUID(),pedido={id,nome:'Natal fictício',lista,modeloId:'m-mkt',variavel:'primeiro_nome',quemResponde:'donatella',inicio:'2026-12-20T13:00:00.000Z',ritmo:30,enviar:false,confirmacao:0,idempotencia:randomUUID()};
 await recusar(()=>disparos.salvarCampanha(ana,{...pedido,enviar:true,confirmacao:5,idempotencia:randomUUID()}),'DISPARO_ENVIO_DESLIGADO');
 igual((await um('SELECT count(*)::int n FROM atendimento_operacao.disparo_campanha WHERE id=$1',[id])).n,0);
 for(const modeloId of ['m-util','m-pend','m-duas','inexistente'])await recusar(()=>disparos.salvarCampanha(ana,{...pedido,modeloId,idempotencia:randomUUID()}),'DISPARO_MODELO_INVALIDO');
 await recusar(()=>disparos.salvarCampanha(ana,{...pedido,ritmo:25,idempotencia:randomUUID()}),'DISPARO_RITMO_INVALIDO');
 await recusar(()=>disparos.salvarCampanha(ana,{...pedido,inicio:'amanhã',idempotencia:randomUUID()}),'DISPARO_INICIO_INVALIDO');
 const salvo=await disparos.salvarCampanha(ana,pedido);igual(salvo,{id,versao:1,situacao:'rascunho'});
 igual(await disparos.salvarCampanha(ana,pedido),salvo);
 await recusar(()=>disparos.salvarCampanha(ana,{...pedido,nome:'Outro nome'}),'IDEMPOTENCIA_DIVERGENTE');
 await recusar(()=>disparos.salvarCampanha(ana,{...pedido,idempotencia:randomUUID()}),'DISPARO_CAMPANHA_CONFLITO');
 const guardados=(await q('SELECT chave,posicao,telefone,nome,situacao,enviado_em FROM atendimento_operacao.disparo_contato WHERE campanha_id=$1 ORDER BY posicao',[id])).rows;
 igual(guardados.map(g=>g.telefone),[5,8,10,13,14].map(tel));igual(guardados.map(g=>g.posicao),[0,1,2,3,4]);igual(guardados.every(g=>g.situacao==='na_fila'&&g.enviado_em===null),true);igual(guardados[0].chave,sem9(tel(5)));
 painel=await disparos.painel(ana);
 const camp=painel.campanhas.find(x=>x.id===id)!;
 igual({nome:camp.nome,situacao:camp.situacao,modeloNome:camp.modeloNome,lista:camp.lista,inicio:camp.inicio,criadaPor:camp.criadaPor,ritmo:camp.ritmo,publico:camp.numeros.publico,versao:camp.versao},{nome:'Natal fictício',situacao:'rascunho',modeloNome:'fim_de_ano_ficticio',lista:'base-ficticia.csv',inicio:'2026-12-20T13:00:00.000Z',criadaPor:'Ana Fictícia',ritmo:30,publico:5,versao:1});
 igual(camp.exclusoes.find(x=>x.motivo==='descadastrado'),{motivo:'descadastrado',quantidade:2});

 // Ações: cancelar o rascunho; retomar enviaria e fica recusado.
 await recusar(()=>disparos.agir(ana,{id,acao:'retomar',versao:1,idempotencia:randomUUID()}),'DISPARO_ENVIO_DESLIGADO');
 await recusar(()=>disparos.agir(ana,{id,acao:'pausar',versao:1,idempotencia:randomUUID()}),'DISPARO_ACAO_INVALIDA');
 await recusar(()=>disparos.agir(ana,{id,acao:'cancelar',versao:7,idempotencia:randomUUID()}),'DISPARO_CAMPANHA_CONFLITO');
 await recusar(()=>disparos.agir(ana,{id:randomUUID(),acao:'cancelar',versao:1,idempotencia:randomUUID()}),'DISPARO_CAMPANHA_AUSENTE');
 igual(await disparos.agir(ana,{id,acao:'cancelar',versao:1,idempotencia:randomUUID()}),{id,versao:2,situacao:'cancelada'});
 await recusar(()=>disparos.agir(ana,{id,acao:'cancelar',versao:2,idempotencia:randomUUID()}),'DISPARO_ACAO_INVALIDA');

 // Teste de envio e permissões.
 await recusar(()=>disparos.testar(ana,{modeloId:'m-mkt',variavel:'primeiro_nome',telefone:tel(3),idempotencia:randomUUID()}),'DISPARO_TESTE_DESLIGADO');
 direitos.delete('configurar');
 await recusar(()=>disparos.conferir(ana,{lista}),'OPERACAO_ACESSO_NEGADO');
 await recusar(()=>disparos.salvarCampanha(ana,{...pedido,id:randomUUID(),idempotencia:randomUUID()}),'OPERACAO_ACESSO_NEGADO');
 await recusar(()=>disparos.salvarRegras(ana,{regras,versao:3,idempotencia:randomUUID()}),'OPERACAO_ACESSO_NEGADO');
 igual((await disparos.painel(ana)).campanhas.length,2);
 direitos.delete('configuracao.visualizar');await recusar(()=>disparos.painel(ana),'OPERACAO_ACESSO_NEGADO');
 direitos.add('configuracao.visualizar');direitos.add('configurar');

 // Primeira gravação das regras ao mesmo tempo: uma vence, a outra recebe conflito.
 await q('DELETE FROM atendimento_operacao.configuracao WHERE chave=$1',[CHAVE_REGRAS_DISPARO]);
 const simultaneas=await Promise.allSettled([disparos.salvarRegras(ana,{regras,versao:0,idempotencia:randomUUID()}),disparos.salvarRegras(ana,{regras,versao:0,idempotencia:randomUUID()})]);
 igual(simultaneas.filter(s=>s.status==='fulfilled').length,1);igual(simultaneas.some(s=>s.status==='rejected'&&String(s.reason).includes('DISPARO_REGRAS_CONFLITO')),true);

 // Auditoria das escritas e nenhum envio: nada na fila, nenhuma chamada externa.
 igual((await um("SELECT count(*)::int n FROM atendimento_operacao.auditoria WHERE autor_id=$1 AND acao IN ('disparos_campanha_criar','disparos_campanha_cancelar','configurar_disparos_regras')",[ana.id])).n,1+1+3+1);
 igual(await efeitos(),antes);igual(enviosExternos,0);
 console.log(JSON.stringify({prova:'disparos-banco',assercoes}));
}finally{await pool.end();}
