import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {Pool} from 'pg';
import {RepositorioOperacaoPg} from '../../src/lib/atendimento/operacao-repositorio-pg';
import {ServicoDisparosOperacao} from '../../src/lib/atendimento/operacao-disparos-servidor';
import {EnvioDisparos,IDENTIDADE_DISPAROS,type NumeroMetaDisparo} from '../../src/lib/atendimento/operacao-disparos-envio';
import {REGRAS_DISPARO_PADRAO,TEXTO_CONFIRMACAO_SAIDA_DISPARO,type ListaDisparo} from '../../src/lib/atendimento/operacao-disparos';
import type {AcaoOperacao,IdentidadeOperacao} from '../../src/lib/atendimento/operacao-tipos';
import type {IntencaoOperacao} from '../../src/lib/atendimento/operacao-envio';

// Prova do envio da Central de Disparos no banco fictício. Nada sai para a Meta: a imagem do
// cabeçalho e o upload respondem por um fetch falso, e as intenções ficam na fila do Chat,
// onde a prova marca o resultado à mão. Todos os telefones são fictícios.
const url=new URL(process.env.OPERACAO_BANCO_TESTE??'');
if(url.protocol!=='postgresql:'||url.pathname!=='/donatella_ensaio_operacao'||!['127.0.0.1','localhost'].includes(url.hostname))throw Error('ENSAIO_ISOLADO_EXIGIDO');
const pool=new Pool({connectionString:url.href,max:6}),direitos=new Set<AcaoOperacao>(['configuracao.visualizar','configurar']);
const ana:IdentidadeOperacao={id:'fixture-disparos-ana',nome:'Ana Fictícia',perfilId:'fixture',sessaoVersao:1,permissoes:[],tipo:'usuario'};
let assercoes=0,enviosExternos=0;
globalThis.fetch=async()=>{enviosExternos++;throw Error('ENVIO_EXTERNO_PROIBIDO');};
const autorizar=async(i:IdentidadeOperacao,a:AcaoOperacao)=>i.id===ana.id?direitos.has(a):i.id===IDENTIDADE_DISPAROS.id&&i.tipo==='automacao'&&['atender','mensagens.adicionar'].includes(a);
const repo=new RepositorioOperacaoPg(pool,autorizar,()=>'operacao','/tmp/disparos-ficticios',undefined,undefined,'humano',{numeroId:'1234567',wabaId:'7654321',ficticio:false});
let ligado=true,deslocamento=0;
const numero:NumeroMetaDisparo={qualidade:'alta',limiteDia:250,limiteConhecido:true,conferidoEm:null};
const meta:string[]=[];
const fetcher=(async(u:string|URL|Request,o?:RequestInit)=>{
 const e=new URL(String(u));meta.push(`${o?.method??'GET'} ${e.hostname}${e.pathname}`);
 if(e.hostname==='scontent.whatsapp.net')return new Response(new Uint8Array([0xff,0xd8,0xff,0xd9]),{headers:{'content-type':'image/jpeg'}});
 if(e.pathname==='/v21.0/1234567/media')return new Response(JSON.stringify({id:'99887766'}),{headers:{'content-type':'application/json'}});
 throw Error('FETCH_INESPERADO');
}) as typeof fetch;
const envio=new EnvioDisparos({repo,ligado:()=>ligado,numero:()=>numero,meta:{token:'token-ficticio',numeroId:'1234567',versao:'v21.0'},fetcher,agora:()=>new Date(Date.now()+deslocamento)});
const disparos=new ServicoDisparosOperacao({repo,numero:()=>'+55 00 0000-0000',envio});
const igual=(a:unknown,b:unknown)=>{assert.deepEqual(a,b);assercoes++;},recusar=async(f:()=>Promise<unknown>,codigo:string)=>{await assert.rejects(f,new RegExp(codigo));assercoes++;};
const q=(sql:string,v:unknown[]=[])=>pool.query(sql,v);
const um=async(sql:string,v:unknown[]=[])=>(await q(sql,v)).rows[0];
const intencao=async(id:string)=>await um('SELECT * FROM atendimento_operacao.intencao WHERE id=$1',[id]) as IntencaoOperacao&{estado:string};
/** Passo do laço depois do intervalo do ritmo (10 por minuto = um a cada 6 segundos): os envios anteriores recuam 7 s. */
const passo=async()=>{await q("UPDATE atendimento_operacao.disparo_contato SET enfileirado_em=enfileirado_em-interval '7 seconds' WHERE enfileirado_em IS NOT NULL");return envio.processarProximo();};
/** Resultado que o worker gravaria depois do POST. */
const marcar=async(ids:string[],estado:string,codigo:string|null=null)=>{await q('UPDATE atendimento_operacao.intencao SET estado=$2,codigo=$3 WHERE id=ANY($1::uuid[])',[ids,estado==='entregue'?'aceito':estado,codigo]);await q('UPDATE atendimento_operacao.mensagem m SET estado=$2 FROM atendimento_operacao.intencao i WHERE i.mensagem_id=m.id AND i.id=ANY($1::uuid[])',[ids,estado]);};
const tel=(n:number)=>'551196100'+String(n).padStart(4,'0'),sem9=(t:string)=>t.slice(0,4)+t.slice(5);
const contatos=async(id:string)=>(await q('SELECT chave,situacao,tentativa,intencao_id,conversa_id,codigo FROM atendimento_operacao.disparo_contato WHERE campanha_id=$1 ORDER BY posicao',[id])).rows;
/** Mensagem do cliente como o webhook grava, e o gancho que roda logo depois. */
async function cliente(conversaId:string,texto:string,metadados:Record<string,unknown>={}){
 const id=randomUUID();await q("INSERT INTO atendimento_operacao.mensagem(id,conversa_id,autor,conteudo,tipo,estado,metadados) VALUES($1,$2,'cliente',$3,'text','recebido',$4::jsonb)",[id,conversaId,texto,JSON.stringify(metadados)]);
 await q('UPDATE atendimento_operacao.conversa SET ultima_cliente_em=now(),ultima_mensagem_em=now() WHERE id=$1',[conversaId]);
 const c=await pool.connect();try{await c.query('BEGIN');const r=await envio.receberMensagemTx(c,{conversaId,mensagemId:id,versao:1,conteudo:texto,tipo:'text'});await c.query('COMMIT');return r;}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
}

try{
 // Regras: todos os dias das 6h às 23h, um número da equipe e confirmação de saída.
 const regras={...REGRAS_DISPARO_PADRAO,dias:'todos' as const,inicio:6,fim:23,numerosEquipe:[tel(90)],confirmarSaida:true};
 await disparos.salvarRegras(ana,{regras,versao:0,idempotencia:randomUUID()});
 const componentes=[{type:'HEADER',format:'IMAGE',example:{header_handle:['https://scontent.whatsapp.net/v/natal-ficticio.jpg']}},{type:'BODY',text:'Oi {{1}}! O Natal está chegando.',example:{body_text:[['Maria']]}},{type:'BUTTONS',buttons:[{type:'QUICK_REPLY',text:'Parar promoções'}]}];
 await q("INSERT INTO atendimento_operacao.modelo(id,nome,idioma,estado,componentes,categoria) VALUES('m-natal','natal_ficticio','pt_BR','APPROVED',$1::jsonb,'MARKETING')",[JSON.stringify(componentes)]);

 // Rascunho com quatro contatos.
 const lista:ListaDisparo={nome:'natal.csv',contatos:[{telefone:tel(1),nome:'ELOÍSA SANTOS'},{telefone:tel(2),nome:''},{telefone:tel(3),nome:'Bruno'},{telefone:tel(4),nome:'Carla'}],invalidos:0,repetidos:0};
 const id=randomUUID();
 igual(await disparos.salvarCampanha(ana,{id,nome:'Natal fictício',lista,modeloId:'m-natal',variavel:'primeiro_nome',quemResponde:'donatella',inicio:null,ritmo:10,enviar:false,confirmacao:0,idempotencia:randomUUID()}),{id,versao:1,situacao:'rascunho'});
 igual((await envio.processarProximo()).estado,'sem_campanha');

 // Sem teste não liga. O teste vai só para número da equipe, com a imagem enviada uma vez à Meta.
 await recusar(()=>disparos.enviarRascunho(ana,{id,versao:1,inicio:null,confirmacao:4,idempotencia:randomUUID()}),'DISPARO_TESTE_PENDENTE_INVALIDO');
 await recusar(()=>disparos.testar(ana,{modeloId:'m-natal',variavel:'primeiro_nome',telefone:tel(1),idempotencia:randomUUID()}),'DISPARO_TESTE_NUMERO_INVALIDO');
 const teste=await disparos.testar(ana,{modeloId:'m-natal',variavel:'primeiro_nome',telefone:tel(90),idempotencia:randomUUID()}) as {telefone:string};
 igual(teste.telefone,tel(90));
 const t=await intencao((await um('SELECT intencao_id FROM atendimento_operacao.disparo_teste')).intencao_id);
 igual({autor:t.autor_id,tipo:t.conteudo.tipo,modelo:t.conteudo.modeloId,variaveis:t.conteudo.variaveis},{autor:IDENTIDADE_DISPAROS.id,tipo:'template',modelo:'m-natal',variaveis:['Ana']});
 igual(JSON.stringify(t.conteudo).includes('99887766'),true);
 igual(await envio.validarEnvio(t),true);
 igual(meta,['GET scontent.whatsapp.net/v/natal-ficticio.jpg','POST graph.facebook.com/v21.0/1234567/media']);

 // Confirmação errada, depois certa: começa agora.
 await recusar(()=>disparos.enviarRascunho(ana,{id,versao:1,inicio:null,confirmacao:3,idempotencia:randomUUID()}),'DISPARO_CONFIRMACAO_INVALIDA');
 igual(await disparos.enviarRascunho(ana,{id,versao:1,inicio:null,confirmacao:4,idempotencia:randomUUID()}),{id,versao:2,situacao:'enviando'});

 // Um contato por passo, no ritmo. Nome com acento vai certo; sem nome, "tudo bem".
 igual((await passo()).estado,'enfileirado');
 igual((await envio.processarProximo()).estado,'aguardando_ritmo');
 igual((await passo()).estado,'enfileirado');
 let cs=await contatos(id);
 igual(cs.map(c=>c.situacao),['enviado','enviado','na_fila','na_fila']);
 const [i1,i2]=[await intencao(cs[0].intencao_id),await intencao(cs[1].intencao_id)];
 igual([i1.conteudo.variaveis,i2.conteudo.variaveis],[['Eloísa'],['tudo bem']]);
 igual((await um('SELECT estado,ficticia FROM atendimento_operacao.conversa WHERE id=$1',[cs[0].conversa_id])),{estado:'humano',ficticia:false});
 igual(await envio.validarEnvio(i1),true);
 igual(meta.length,2);

 // Pausar devolve à fila quem ainda não saiu; a intenção cancelada não passa mais.
 await marcar([i1.id],'entregue');
 igual(await disparos.agir(ana,{id,acao:'pausar',versao:2,idempotencia:randomUUID()}),{id,versao:3,situacao:'pausada'});
 cs=await contatos(id);
 igual(cs.map(c=>[c.situacao,c.tentativa]),[['enviado',0],['na_fila',1],['na_fila',0],['na_fila',0]]);
 igual((await intencao(i2.id)).estado,'cancelado');
 igual(await envio.validarEnvio(await intencao(i2.id)),false);
 igual((await envio.processarProximo()).estado,'sem_campanha');

 // Retomar: o contato devolvido volta com outra intenção, e a mensagem do disparo não o tira por "atendimento humano".
 igual(await disparos.agir(ana,{id,acao:'retomar',versao:3,idempotencia:randomUUID()}),{id,versao:4,situacao:'enviando'});
 igual((await passo()).estado,'enfileirado');
 cs=await contatos(id);
 igual([cs[1].situacao,cs[1].intencao_id!==i2.id],['enviado',true]);

 // Descadastro antes da vez: o contato 3 sai na hora do envio.
 await q("INSERT INTO atendimento_operacao.disparo_descadastro(chave,id,telefone,nome,como,detalhe) VALUES($1,$2,$3,'Bruno','equipe','Marcado no Chat')",[sem9(tel(3)),randomUUID(),tel(3)]);
 igual(await passo(),{estado:'fora',codigo:'descadastrado'});

 // "Sair" de quem recebeu tira da lista e pede a confirmação; pergunta comum não.
 igual(await cliente(cs[0].conversa_id,'Quero sair às 10h, vocês entregam em Moema?'),false);
 igual(await cliente(cs[0].conversa_id,'Sair'),true);
 igual(await um('SELECT como,confirmar,campanha_id FROM atendimento_operacao.disparo_descadastro WHERE chave=$1',[sem9(tel(1))]),{como:'palavra',confirmar:true,campanha_id:id});
 igual(await cliente(cs[1].conversa_id,'Parar promoções',{tipoOriginal:'button',respostaBotao:true,payloadBotao:'Parar promoções'}),true);
 igual((await um('SELECT como FROM atendimento_operacao.disparo_descadastro WHERE chave=$1',[sem9(tel(2))])).como,'botao');
 igual(await envio.validarEnvio(await intencao(cs[1].intencao_id)),false);
 igual((await envio.processarProximo()).estado,'confirmacao');
 const confirmacao=await intencao((await um('SELECT confirmacao_intencao_id id FROM atendimento_operacao.disparo_descadastro WHERE chave=$1',[sem9(tel(1))])).id);
 igual({tipo:confirmacao.conteudo.tipo,texto:confirmacao.conteudo.texto},{tipo:'text',texto:TEXTO_CONFIRMACAO_SAIDA_DISPARO});
 igual(await envio.validarEnvio(confirmacao),true);
 igual((await envio.processarProximo()).estado,'confirmacao');

 // Último contato; a campanha conclui quando a fila do Chat esvazia.
 igual((await passo()).estado,'enfileirado');
 igual((await passo()).estado,'aguardando_envios');
 cs=await contatos(id);
 await marcar(cs.filter(c=>c.intencao_id&&c.intencao_id!==i1.id).map(c=>c.intencao_id),'entregue');
 igual((await passo()).estado,'concluida');

 // Números da tela e Feed vindos dos envios.
 let painel=await disparos.painel(ana);
 let camp=painel.campanhas.find(c=>c.id===id)!;
 igual({situacao:camp.situacao,naFila:camp.naFila,publico:camp.numeros.publico,enviados:camp.numeros.enviados,entregues:camp.numeros.entregues,responderam:camp.numeros.responderam,descadastros:camp.numeros.descadastros,motivoPausa:camp.motivoPausa},
  {situacao:'concluida',naFila:0,publico:4,enviados:3,entregues:3,responderam:2,descadastros:2,motivoPausa:null});
 igual(camp.exclusoes,[{motivo:'descadastrado',quantidade:1}]);
 igual({envio:painel.envio,qualidade:painel.numero.qualidade,limiteDia:painel.numero.limiteDia,usadosHoje:painel.numero.usadosHoje,testes:painel.testes.length},{envio:true,qualidade:'alta',limiteDia:250,usadosHoje:3,testes:1});
 const feed=await disparos.feed(ana,new URL('https://x.invalid/?periodo=hoje&filtro=todos&pagina=0&campanhaId='+id));
 igual(feed.registros.length,3);
 igual(feed.registros.find(r=>r.telefone==='(11) 96100-0001')?.resposta,'Quero sair às 10h, vocês entregam em Moema?');
 igual(feed.registros.filter(r=>r.descadastro).map(r=>r.descadastro).sort(),['botao','palavra']);
 igual((await disparos.feed(ana,new URL('https://x.invalid/?periodo=hoje&filtro=descadastros&pagina=0'))).registros.length,2);

 // Pausa sozinha por erro da Meta que vale para a campanha toda; retomar zera as contas.
 const id2=randomUUID();
 const lista2:ListaDisparo={nome:'natal-2.csv',contatos:[5,6,7].map(n=>({telefone:tel(n),nome:'Contato '+n})),invalidos:0,repetidos:0};
 await recusar(()=>disparos.salvarCampanha(ana,{id:randomUUID(),nome:'Comercial fictício',lista:lista2,modeloId:'m-natal',variavel:'primeiro_nome',quemResponde:'comercial',inicio:null,ritmo:10,enviar:true,confirmacao:3,idempotencia:randomUUID()}),'DISPARO_COMERCIAL_INDISPONIVEL');
 igual(await disparos.salvarCampanha(ana,{id:id2,nome:'Natal fictício 2',lista:lista2,modeloId:'m-natal',variavel:'primeiro_nome',quemResponde:'donatella',inicio:null,ritmo:10,enviar:true,confirmacao:3,idempotencia:randomUUID()}),{id:id2,versao:2,situacao:'enviando'});
 igual((await passo()).estado,'enfileirado');
 await marcar([(await contatos(id2))[0].intencao_id],'recusado','META_CODIGO_131031');
 igual(await passo(),{estado:'pausada',codigo:'META_131031'});
 camp=(await disparos.painel(ana)).campanhas.find(c=>c.id===id2)!;
 igual({situacao:camp.situacao,motivo:camp.motivoPausa,naFila:camp.naFila,falhas:camp.falhas},{situacao:'pausada',motivo:'META_131031',naFila:2,falhas:[{codigo:'131031',quantidade:1}]});
 ligado=false;
 await recusar(()=>disparos.agir(ana,{id:id2,acao:'retomar',versao:camp.versao,idempotencia:randomUUID()}),'DISPARO_ENVIO_DESLIGADO');
 igual((await envio.processarProximo()).estado,'desligado');
 ligado=true;
 igual((await disparos.agir(ana,{id:id2,acao:'retomar',versao:camp.versao,idempotencia:randomUUID()})).situacao,'enviando');
 igual((await passo()).estado,'enfileirado');

 // Fora do horário das Regras, espera.
 const alvo=new Date();alvo.setUTCHours(6,0,0,0);if(alvo.getTime()<=Date.now())alvo.setUTCDate(alvo.getUTCDate()+1);deslocamento=alvo.getTime()-Date.now(); // 3h em São Paulo
 igual((await envio.processarProximo()).estado,'fora_do_horario');

 // Cancelar devolve quem estava na fila do Chat e para.
 cs=await contatos(id2);
 const pendente=cs.find(c=>c.situacao==='enviado'&&c.tentativa===0&&c.codigo===null&&c.intencao_id&&c.chave===sem9(tel(6)))!;
 igual((await intencao(pendente.intencao_id)).estado,'pendente');
 const v=(await disparos.painel(ana)).campanhas.find(c=>c.id===id2)!.versao;
 igual((await disparos.agir(ana,{id:id2,acao:'cancelar',versao:v,idempotencia:randomUUID()})).situacao,'cancelada');
 igual((await intencao(pendente.intencao_id)).estado,'cancelado');

 // Auditoria do envio e nenhuma chamada externa fora do fetch falso.
 const acoes=(await q("SELECT acao,count(*)::int n FROM atendimento_operacao.auditoria WHERE acao LIKE 'disparos_%' GROUP BY acao ORDER BY acao")).rows;
 igual(Object.fromEntries(acoes.map(a=>[a.acao,a.n])),{disparos_campanha_cancelar:1,disparos_campanha_concluir:1,disparos_campanha_criar:2,disparos_campanha_enviar:2,disparos_campanha_pausar:1,disparos_campanha_pausar_sozinha:1,disparos_campanha_retomar:2,disparos_teste:1});
 igual(enviosExternos,0);
 console.log(JSON.stringify({prova:'disparos-envio-banco',assercoes}));
}finally{await pool.end();}
