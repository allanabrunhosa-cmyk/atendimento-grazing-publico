import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {Pool} from 'pg';
import {RepositorioOperacaoPg} from '../../src/lib/atendimento/operacao-repositorio-pg';
import {ServicoDisparosEmail,criarRotaImagemEmail} from '../../src/lib/atendimento/operacao-disparos-email-servidor';
import type {ConteudoEmail,ListaEmail} from '../../src/lib/atendimento/operacao-disparos-email';
import type {AcaoOperacao,IdentidadeOperacao} from '../../src/lib/atendimento/operacao-tipos';

// Prova do canal E-mail no banco fictício, com o mesmo usuário de banco do servidor:
// lista, rascunho, troca de lista, regras, cota, foto e recusa de envio. Nada sai para fora.
const url=new URL(process.env.OPERACAO_BANCO_TESTE??'');
if(url.protocol!=='postgresql:'||url.pathname!=='/donatella_ensaio_operacao'||!['127.0.0.1','localhost'].includes(url.hostname))throw Error('ENSAIO_ISOLADO_EXIGIDO');
const dono=new Pool({connectionString:url.href,max:2}),pool=new Pool({connectionString:url.href,max:4,options:'-c role=donatella_operacao_app'});
const pessoa=(id:string,nome:string):IdentidadeOperacao=>({id:'fixture-email-'+id,nome,perfilId:'fixture',sessaoVersao:1,permissoes:[],tipo:'usuario'});
const ana=pessoa('ana','Ana Fictícia'),bia=pessoa('bia','Bia Fictícia');
let assercoes=0,externos=0;globalThis.fetch=async()=>{externos++;throw Error('ENVIO_EXTERNO_PROIBIDO');};
const autorizar=async(i:IdentidadeOperacao,a:AcaoOperacao)=>a==='configuracao.visualizar'||i.id===ana.id&&a==='configurar';
const repo=new RepositorioOperacaoPg(pool,autorizar,()=>'operacao','/tmp/disparos-ficticios',undefined,undefined,'humano',{numeroId:'1234567',wabaId:'7654321',ficticio:false});
const email=new ServicoDisparosEmail({repo,origem:'https://painel.exemplo.com.br',remetente:{nome:'Grazing Table',endereco:'',dominioVerificado:false},produtos:async()=>{throw Error('SITE_INDISPONIVEL');}});
const igual=(a:unknown,b:unknown)=>{assert.deepEqual(a,b);assercoes++;},recusar=async(f:()=>Promise<unknown>,codigo:string)=>{await assert.rejects(f,new RegExp(codigo));assercoes++;};
const e=(n:string)=>n+'@email-prova.exemplo.com',lista=(nome:string,ns:string[],invalidos=0,repetidos=0):ListaEmail=>({nome,contatos:ns.map(n=>({email:e(n),nome:'Cliente'})),invalidos,repetidos});
const conteudo:ConteudoEmail={assunto:'Oi',previa:'',modelo:'carta',imagem:null,imagemDescricao:'',titulo:'',texto:'Oi, {{nome}}!\n\nTexto.',produtos:[],botaoTexto:'Ver',botaoLink:'https://loja.exemplo.com.br/'};
const pedido=(id:string,versao:number|null,x:Record<string,unknown>={})=>({id,versao,nome:'Prova',conteudo,lista:null,inicio:null,dias:3,enviar:false,confirmacao:0,idempotencia:randomUUID(),...x});
const guardados=async(id:string)=>(await dono.query('SELECT email FROM atendimento_operacao.email_contato WHERE campanha_id=$1 ORDER BY posicao',[id])).rows.map(r=>r.email.split('@')[0]);
const da=async(id:string)=>(await email.painel(ana)).campanhas.find(c=>c.id===id)!;

try{
 // Permissões antigas do servidor, que o banco fictício não traz. As das tabelas de e-mail vêm só da SQL 052.
 await dono.query('GRANT USAGE ON SCHEMA atendimento_operacao TO donatella_operacao_app; GRANT SELECT,INSERT,UPDATE ON atendimento_operacao.configuracao,atendimento_operacao.comando TO donatella_operacao_app; GRANT SELECT ON atendimento_operacao.woo_pedido TO donatella_operacao_app; GRANT INSERT ON atendimento_operacao.auditoria TO donatella_operacao_app');
 // Sem regras salvas, o painel abre com o padrão. Site fora do ar não derruba a tela.
 const p0=await email.painel(bia);igual([p0.envio,p0.versaoRegras,p0.regras.respostasPara,p0.produtos],[false,0,'',[]]);
 const regras={respostasPara:e('respostas'),emailsEquipe:[e('equipe')],intervaloDias:14,pausarFalhasPct:5,janelaPedidoDias:7};
 await recusar(()=>email.salvarRegras(bia,{regras,versao:0,idempotencia:randomUUID()}),'OPERACAO_ACESSO_NEGADO');
 igual(await email.salvarRegras(ana,{regras,versao:0,idempotencia:randomUUID()}),{versao:1});
 await recusar(()=>email.salvarRegras(ana,{regras,versao:0,idempotencia:randomUUID()}),'DISPARO_REGRAS_CONFLITO');
 igual((await email.painel(ana)).regras,regras);

 // Quem saiu, voltou, denunciou ou recebeu há pouco fica de fora. Quem recebeu há mais tempo entra.
 for(const [n,como] of [['saiu','link'],['voltou','voltou'],['spam','denuncia'],['marcado','equipe']])await dono.query('INSERT INTO atendimento_operacao.email_descadastro(email,id,como) VALUES($1,$2,$3)',[e(n),randomUUID(),como]);
 const antiga=randomUUID();await email.salvarCampanha(ana,pedido(antiga,null,{nome:'Antiga',lista:lista('antiga.csv',['recente','antigo','quicou'])}));
 await dono.query("UPDATE atendimento_operacao.email_contato SET enviado_em=now()-CASE WHEN email=$2 THEN interval '40 days' ELSE interval '1 second' END,situacao=CASE WHEN email=$3 THEN 'falhou' ELSE 'clicou' END,codigo=CASE WHEN email=$3 THEN 'caixa_cheia' END WHERE campanha_id=$1",[antiga,e('antigo'),e('quicou')]);
 const completa=lista('a.csv',['um','saiu','voltou','spam','marcado','recente','antigo','dois'],2,1);
 const conf=await email.conferir(ana,{lista:completa});
 igual([conf.linhas,conf.recebem,conf.novos],[11,3,2]);
 igual(Object.fromEntries(conf.exclusoes.map(x=>[x.motivo,x.quantidade])),{email_invalido:2,repetido:1,descadastrado:2,voltou:1,denunciou:1,recebeu_recente:1});
 await recusar(()=>email.conferir(bia,{lista:completa}),'OPERACAO_ACESSO_NEGADO');

 // Números, falhas e feed a partir das situações. Clicou conta também como entregue e aberto.
 const n=(await da(antiga));igual([n.numeros.enviados,n.numeros.entregues,n.numeros.abertos,n.numeros.clicaram,n.numeros.falharam,n.falhas],[3,2,2,2,1,[{codigo:'caixa_cheia',quantidade:1}]]);
 const feed=(q:string)=>email.feed(bia,new URL('https://x.exemplo.com/?'+q));
 igual((await feed('periodo=7d')).registros.length,2);igual((await feed('periodo=7d&filtro=falharam')).registros.map(r=>[r.email,r.falha]),[[e('quicou'),'caixa_cheia']]);
 igual((await feed('periodo=7d&busca=%25')).registros.length,0);igual((await feed('periodo=7d&busca=recente')).registros.length,1);
 await recusar(()=>feed('periodo=ano'),'DISPARO_FEED_INVALIDO');await recusar(()=>feed('filtro=constructor'),'DISPARO_FEED_INVALIDO');
 igual((await email.painel(ana)).cota,{limiteContatos:1000,usados:3});

 // Rascunho: cria, repete o pedido sem duplicar, edita sem lista e com lista nova.
 const id=randomUUID(),criar=pedido(id,null,{lista:completa});
 igual(await email.salvarCampanha(ana,criar),{id,versao:1,situacao:'rascunho'});igual(await email.salvarCampanha(ana,criar),{id,versao:1,situacao:'rascunho'});
 igual(await guardados(id),['um','antigo','dois']);
 await recusar(()=>email.salvarCampanha(ana,pedido(id,null,{lista:completa})),'DISPARO_CAMPANHA_CONFLITO');
 await recusar(()=>email.salvarCampanha(bia,pedido(id,1)),'OPERACAO_ACESSO_NEGADO');
 igual((await email.salvarCampanha(ana,pedido(id,1,{nome:'Prova 2',dias:1}))).versao,2);igual((await da(id)).naFila,3);
 await recusar(()=>email.salvarCampanha(ana,pedido(id,1)),'DISPARO_CAMPANHA_CONFLITO');
 igual((await email.salvarCampanha(ana,pedido(id,2,{lista:lista('b.csv',['tres','um'])}))).versao,3);igual(await guardados(id),['tres','um']);
 const c3=await da(id);igual([c3.nome,c3.lista,c3.exclusoes,c3.conteudo],['Prova','b.csv',[],conteudo]);
 // Lista sem ninguém para receber não troca a que estava guardada.
 await recusar(()=>email.salvarCampanha(ana,pedido(id,3,{lista:lista('c.csv',['saiu'])})),'DISPARO_SEM_CONTATOS_INVALIDO');igual(await guardados(id),['tres','um']);
 await recusar(()=>email.salvarCampanha(ana,pedido(randomUUID(),null)),'DISPARO_LISTA_INVALIDA');await recusar(()=>email.salvarCampanha(ana,pedido(randomUUID(),1)),'DISPARO_CAMPANHA_AUSENTE');

 // Envio desligado: enviar, agendar, testar, pausar e retomar são recusados e nada muda.
 await recusar(()=>email.salvarCampanha(ana,pedido(id,3,{enviar:true,confirmacao:2})),'DISPARO_ENVIO_DESLIGADO');await recusar(()=>email.testar(ana,{}),'DISPARO_TESTE_DESLIGADO');
 const agir=(acao:string,versao:number)=>email.agir(ana,{id,acao,versao,idempotencia:randomUUID()});
 await recusar(()=>agir('retomar',3),'DISPARO_ENVIO_DESLIGADO');await recusar(()=>agir('pausar',3),'DISPARO_ACAO_INVALIDA');igual((await da(id)).versao,3);
 igual(await agir('cancelar',3),{id,versao:4,situacao:'cancelada'});await recusar(()=>agir('cancelar',4),'DISPARO_ACAO_INVALIDA');await recusar(()=>email.salvarCampanha(ana,pedido(id,4)),'DISPARO_EDICAO_INVALIDA');

 // Foto: a mesma entra uma vez, o link serve os mesmos bytes, e embutida no conteúdo é recusada.
 const bytes=Buffer.concat([Buffer.from([0xff,0xd8,0xff,0xe0]),Buffer.alloc(5000,9)]),imagem='data:image/jpeg;base64,'+bytes.toString('base64');
 const {url:link}=await email.guardarImagem(ana,{imagem});igual((await email.guardarImagem(ana,{imagem})).url,link);
 await recusar(()=>email.guardarImagem(bia,{imagem}),'OPERACAO_ACESSO_NEGADO');
 let recebido:unknown;await criarRotaImagemEmail(pool)({method:'GET'} as never,{writeHead(){},end:(b:unknown)=>{recebido=b;}} as never,new URL(link).pathname);igual(recebido,bytes);
 await recusar(()=>email.salvarCampanha(ana,pedido(randomUUID(),null,{lista:lista('d.csv',['quatro']),conteudo:{...conteudo,modelo:'destaque',imagem}})),'DISPARO_EMAIL_IMAGEM_INVALIDA');
 const comFoto=randomUUID();await email.salvarCampanha(ana,pedido(comFoto,null,{lista:lista('d.csv',['quatro']),conteudo:{...conteudo,modelo:'destaque',imagem:link}}));igual((await da(comFoto)).conteudo.imagem,link);

 // Lista no tamanho máximo cabe no tempo do servidor.
 const grande=randomUUID(),t=Date.now();await email.salvarCampanha(ana,pedido(grande,null,{lista:lista('grande.csv',Array.from({length:5000},(_,k)=>'g'+k))}));igual((await da(grande)).naFila,5000);igual(Date.now()-t<8000,true);
 // O servidor não apaga campanha, descadastro nem foto.
 for(const tabela of ['email_campanha','email_descadastro','email_imagem'])await recusar(()=>pool.query(`DELETE FROM atendimento_operacao.${tabela}`),'permission denied|permissão negada');
 igual(externos,0);
 console.log(`PROVA_DISPAROS_EMAIL_OK ${assercoes} asserções`);
}finally{await pool.end();await dono.end();}
