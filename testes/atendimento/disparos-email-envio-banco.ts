import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {Pool} from 'pg';
import {RepositorioOperacaoPg} from '../../src/lib/atendimento/operacao-repositorio-pg';
import {ServicoDisparosEmail,regrasEmailTx} from '../../src/lib/atendimento/operacao-disparos-email-servidor';
import {ClienteResend,EnvioEmailResend} from '../../src/lib/atendimento/operacao-disparos-email-envio';
import {receberRetornoEmailTx} from '../../src/lib/atendimento/operacao-disparos-email-retornos';
import type {ConteudoEmail,ListaEmail} from '../../src/lib/atendimento/operacao-disparos-email';
import type {IdentidadeOperacao} from '../../src/lib/atendimento/operacao-tipos';

// Prova do envio de e-mail no banco fictício, com uma Resend em memória que cai, perde
// respostas e guarda contatos a mais. Nada sai para fora.
const url=new URL(process.env.OPERACAO_BANCO_TESTE??'');
if(url.protocol!=='postgresql:'||url.pathname!=='/donatella_ensaio_operacao'||!['127.0.0.1','localhost'].includes(url.hostname))throw Error('ENSAIO_ISOLADO_EXIGIDO');
const dono=new Pool({connectionString:url.href,max:2}),pool=new Pool({connectionString:url.href,max:4,options:'-c role=donatella_operacao_app'});
globalThis.fetch=async()=>{throw Error('ENVIO_EXTERNO_PROIBIDO');};
let assercoes=0;const igual=(a:unknown,b:unknown,m?:string)=>{assert.deepEqual(a,b,m);assercoes++;},recusar=async(f:()=>Promise<unknown>,c:string)=>{await assert.rejects(f,new RegExp(c));assercoes++;};
const ana:IdentidadeOperacao={id:'fixture-envio-ana',nome:'Ana Fictícia',perfilId:'fixture',sessaoVersao:1,permissoes:[],tipo:'usuario'};
const repo=new RepositorioOperacaoPg(pool,async()=>true,()=>'operacao','/tmp/disparos-ficticios',undefined,undefined,'humano',{numeroId:'1234567',wabaId:'7654321',ficticio:false});

/* Resend em memória */
type Contato={id:string;email:string;first_name:string;unsubscribed:boolean;grupos:Set<string>};
const r={contatos:new Map<string,Contato>(),grupos:new Map<string,string>([['00000000-geral','General']]),campanhas:new Map<string,{status:string;segment_id:string;html:string;subject:string;reply_to:string;para:string[]}>(),emails:[] as {to:string[];html:string;subject:string}[],chaves:new Set<string>(),
 falhar:null as null|((m:string,c:string)=>'cai'|'perde'|number|null)};
const json=(d:unknown,status=200)=>new Response(JSON.stringify(d),{status});
const fetcher=(async(u:string,o:{method:string;body?:string;headers:Record<string,string>})=>{
 const {pathname:c,searchParams:q}=new URL(u),m=o.method,b=o.body?JSON.parse(o.body):{},p=c.split('/').map(decodeURIComponent),f=r.falhar?.(m,c);
 if(f==='cai')throw Error('rede');if(typeof f==='number')return json({name:'erro',message:f===403?'You have reached your contacts quota.':'x'},f);
 const responder=():Response=>{
  if(c==='/domains')return json({data:[{name:'envio.exemplo.com.br',status:'verified'}]});
  if(c==='/emails'){const k=o.headers['Idempotency-Key'];if(!r.chaves.has(k)){r.chaves.add(k);r.emails.push(b);}return json({id:randomUUID()});}
  if(p[1]==='segments'){
   if(m==='GET')return json({data:[...r.grupos].map(([id,name])=>({id,name}))});
   if(m==='POST'){if(r.grupos.size>=3)return json({name:'validation_error',message:'segments limit'},422);const id=randomUUID();r.grupos.set(id,b.name);return json({id});}
   r.grupos.delete(p[2]);for(const x of r.contatos.values())x.grupos.delete(p[2]);return json({deleted:true});
  }
  if(p[1]==='contacts'){
   if(!p[2]&&m==='GET'){const todos=[...r.contatos.values()].filter(x=>x.grupos.has(q.get('segment_id')!)),i=q.get('after')?todos.findIndex(x=>x.id===q.get('after'))+1:0;return json({data:todos.slice(i,i+100).map(({grupos,...x})=>(void grupos,x)),has_more:todos.length>i+100});}
   if(!p[2]){r.contatos.set(b.email,{id:randomUUID(),email:b.email,first_name:b.first_name,unsubscribed:false,grupos:new Set(b.segments.map((s:{id:string})=>s.id))});return json({id:r.contatos.get(b.email)!.id});}
   const x=r.contatos.get(p[2]);if(!x)return json({},404);
   if(p[3]==='segments'){if(m==='POST')x.grupos.add(p[4]);else x.grupos.delete(p[4]);return json({id:x.id});}
   if(m==='PATCH')Object.assign(x,b);return json(x);
  }
  if(p[1]==='broadcasts'){
   if(!p[2]){const id=randomUUID();r.campanhas.set(id,{...b,status:'draft',para:[]});return json({id});}
   const x=r.campanhas.get(p[2]);if(!x)return json({},404);
   if(p[3]==='send'){assert.equal(x.status,'draft','DISPARO_REPETIDO');x.status='sent';x.para=[...r.contatos.values()].filter(y=>y.grupos.has(x.segment_id)&&!y.unsubscribed).map(y=>y.email);return json({id:p[2]});}
   if(m==='DELETE'){r.campanhas.delete(p[2]);return json({});}return json({id:p[2],status:x.status});
  }
  throw Error('ROTA_FICTICIA '+m+' '+c);
 };
 const resposta=responder();if(f==='perde')throw Error('resposta perdida');return resposta;
}) as unknown as typeof fetch;

/** Quanto o relógio do worker está adiantado. */
let relogio=0,ligado=true;
const remetente={nome:'Loja Exemplo',endereco:'contato@envio.exemplo.com.br',dominioVerificado:false};
const criar=()=>new EnvioEmailResend({repo,resend:new ClienteResend({chave:'re_ficticia_0000',fetcher}),remetente,limiteContatos:1000,ligado:()=>ligado,regras:async tx=>(await regrasEmailTx(tx)).regras,agora:()=>new Date(Date.now()+relogio)});
let envio=criar();const email=new ServicoDisparosEmail({repo,envio,origem:'https://painel.exemplo.com.br',remetente});
const e=(n:string)=>n+'@envio-prova.exemplo.com',lista=(ns:string[],nome='Cliente'):ListaEmail=>({nome:'l.csv',contatos:ns.map(n=>({email:e(n),nome:n.startsWith('sem')?'':nome})),invalidos:0,repetidos:0});
const conteudo:ConteudoEmail={assunto:'Novidade',previa:'',modelo:'carta',imagem:null,imagemDescricao:'',titulo:'',texto:'Oi, {{nome}}!\n\nTexto {{{contact.email}}}.',produtos:[],botaoTexto:'Ver',botaoLink:'https://loja.exemplo.com.br/'};
const nova=(ns:string[],x:Record<string,unknown>={})=>({id:randomUUID(),versao:null,nome:'Prova',conteudo,lista:lista(ns),inicio:null,dias:1,enviar:true,confirmacao:ns.length,idempotencia:randomUUID(),...x});
const da=async(id:string)=>(await email.painel(ana)).campanhas.find(c=>c.id===id)!;
const agir=async(id:string,acao:string)=>email.agir(ana,{id,acao,versao:(await da(id)).versao,idempotencia:randomUUID()});
/** Roda o worker até um estado de espera, adiantando o relógio nas esperas curtas. */
async function rodar(ate:string[],max=600){let p;for(let k=0;k<max;k++){p=await envio.processarProximo();if(ate.includes(p.estado))return p;if(p.estado==='aguardando_resend'||p.estado==='incerto')relogio+=61_000;}throw Error(`NAO_CHEGOU ${ate} ${JSON.stringify(p)}`);}
const disparos=()=>[...r.campanhas.values()].filter(x=>x.status==='sent'),recebidos=()=>disparos().flatMap(x=>x.para.map(y=>y.split('@')[0]));
const retorno=(tipo:string,broadcast_id:string,n:string,x:Record<string,unknown>={})=>repo.transacao(tx=>receberRetornoEmailTx(tx,{type:tipo,created_at:new Date().toISOString(),data:{broadcast_id,to:[e(n)],...x}}));

try{
 await dono.query('GRANT USAGE ON SCHEMA atendimento_operacao TO donatella_operacao_app; GRANT SELECT,INSERT,UPDATE ON atendimento_operacao.configuracao,atendimento_operacao.comando,atendimento_operacao.woo_pedido TO donatella_operacao_app; GRANT INSERT ON atendimento_operacao.auditoria TO donatella_operacao_app');
 await dono.query('TRUNCATE atendimento_operacao.email_campanha,atendimento_operacao.email_contato,atendimento_operacao.email_lote,atendimento_operacao.email_descadastro,atendimento_operacao.email_teste');
 const v0=(await email.painel(ana)).versaoRegras;await email.salvarRegras(ana,{regras:{respostasPara:e('respostas'),emailsEquipe:[e('equipe')],intervaloDias:14,pausarFalhasPct:5,janelaPedidoDias:7},versao:v0,idempotencia:randomUUID()});

 // Só liga com domínio verificado, teste recente do mesmo e-mail e confirmação certa.
 await recusar(()=>email.salvarCampanha(ana,nova(['a'])),'DISPARO_EMAIL_DOMINIO_INVALIDO');igual(await envio.conferirDominio(),true);
 await recusar(()=>email.salvarCampanha(ana,nova(['a'])),'DISPARO_EMAIL_TESTE_PENDENTE_INVALIDO');
 const teste={conteudo,campanha:'Prova',email:e('equipe'),idempotencia:randomUUID()};
 await recusar(()=>email.testar(ana,{...teste,email:e('cliente')}),'DISPARO_EMAIL_TESTE_INVALIDO');
 await recusar(()=>email.testar(ana,{...teste,conteudo:{...conteudo,assunto:'{{nome}}, oi'}}),'DISPARO_EMAIL_CONTEUDO_INVALIDO');
 await email.testar(ana,teste);igual([r.emails.length,r.emails[0].to,r.emails[0].html.includes('Oi, Ana!'),(await email.painel(ana)).testes.length],[1,[e('equipe')],true,1]);
 await recusar(()=>email.salvarCampanha(ana,nova(['a'],{confirmacao:2})),'DISPARO_CONFIRMACAO_INVALIDA');
 await recusar(()=>email.salvarCampanha(ana,nova(Array.from({length:1001},(_,k)=>'c'+k))),'DISPARO_EMAIL_COTA_INVALIDA');
 igual((await email.painel(ana)).campanhas.length,0);

 // Campanha completa: com e sem nome em partes separadas, quem já saiu na Resend não volta, e quem
 // saiu depois de ligar também fica fora. Contato antigo de outro grupo não entra.
 r.contatos.set(e('saiu'),{id:randomUUID(),email:e('saiu'),first_name:'',unsubscribed:true,grupos:new Set()});r.contatos.set(e('estranho'),{id:randomUUID(),email:e('estranho'),first_name:'X',unsubscribed:false,grupos:new Set()});
 const n1=nova(['a','b','c','sem1','saiu','equipesaiu'],{lista:lista(['a','b','c','sem1','saiu','equipesaiu'],'M<b>{{')});igual((await email.salvarCampanha(ana,n1)).situacao,'enviando');
 await dono.query("INSERT INTO atendimento_operacao.email_descadastro(email,id,como) VALUES($1,$2,'equipe')",[e('equipesaiu'),randomUUID()]);
 await rodar(['concluida']);
 igual(disparos().map(x=>x.para.map(y=>y.split('@')[0])),[['a','b','c'],['sem1']]);
 const [comNome,semNome]=disparos();igual([comNome.html.includes('Oi, {{{contact.first_name}}}!'),semNome.html.includes('Oi!'),comNome.html.includes('href="{{{RESEND_UNSUBSCRIBE_URL}}}"'),comNome.html.includes('{{{contact.email'),comNome.reply_to],[true,true,true,false,e('respostas')]);
 igual(r.contatos.get(e('a'))!.first_name,'Mb');igual(r.contatos.get(e('saiu'))!.unsubscribed,true);
 const c1=await da(n1.id);igual([c1.situacao,c1.numeros.enviados,c1.naFila],['concluida',4,0]);
 relogio+=11*60_000;await envio.processarProximo();await envio.processarProximo();igual([...r.grupos.values()],['General']);igual((await envio.processarProximo()).estado,'sem_campanha');
 // Quem recebeu agora não recebe outra em seguida.
 await recusar(()=>email.salvarCampanha(ana,nova(['a'],{confirmacao:1})),'DISPARO_SEM_CONTATOS_INVALIDO');

 // Retornos: andam só para a frente, falha tira da lista e link de sair não conta como clique.
 const b1=[...r.campanhas].find(([,x])=>x===comNome)![0];
 await retorno('email.clicked',b1,'a',{click:{link:'https://loja.exemplo.com.br/'}});await retorno('email.delivered',b1,'a');await retorno('email.opened',b1,'a');
 await retorno('email.delivered',b1,'b');await retorno('email.clicked',b1,'b',{click:{link:'https://resend.com/unsubscribe?x=1'}});await retorno('email.complained',b1,'b');await retorno('email.complained',b1,'b');
 await retorno('email.bounced',b1,'c',{bounce:{type:'Permanent',subType:'General'}});await retorno('email.delivered',b1,'c');
 await retorno('email.opened',randomUUID(),'sem1');await repo.transacao(tx=>receberRetornoEmailTx(tx,{type:'contact.updated',data:{email:e('sem1'),unsubscribed:true}}));
 await repo.transacao(tx=>receberRetornoEmailTx(tx,{type:'contact.updated',data:{email:e('desconhecido'),unsubscribed:true}}));
 const n=(await da(n1.id)).numeros;igual([n.entregues,n.abertos,n.clicaram,n.falharam,n.denuncias,n.descadastros],[2,1,1,1,1,1]);
 igual(Object.fromEntries((await dono.query("SELECT email,como FROM atendimento_operacao.email_descadastro WHERE campanha_id=$1",[n1.id])).rows.map(x=>[x.email.split('@')[0],x.como])),{b:'denuncia',c:'voltou',sem1:'link'});

 // Pedido pago com o mesmo e-mail depois do envio conta uma vez; não pago ou anterior, não.
 const pedido=(id:string,status:string,n:string,min:number)=>dono.query("INSERT INTO atendimento_operacao.woo_pedido(empresa_id,external_id,status,conteudo) VALUES('prova-email',$1,$2,$3::jsonb) ON CONFLICT(empresa_id,external_id) DO UPDATE SET status=excluded.status,conteudo=excluded.conteudo",[id,status,JSON.stringify({total:'150.50',date_created_gmt:new Date(Date.now()+min*60_000).toISOString().slice(0,19),billing:{email:e(n).toUpperCase()}})]);
 await pedido('901','processing','a',5);await pedido('902','pending','a',5);await pedido('903','completed','a',-60);
 const p1=(await da(n1.id)).numeros;igual([p1.pedidos,p1.receita],[1,'150.50']);
 const feed=await email.feed(ana,new URL('https://x.exemplo.com/?periodo=hoje&filtro=pedidos'));igual(feed.registros.map(x=>[x.email,x.pedido]),[[e('a'),{numero:'901',valor:'150.50'}]]);

 // Resend caindo: respostas perdidas em qualquer passo não duplicam grupo, contato nem disparo.
 const antes=disparos().length;let k=7;r.falhar=()=>{k=k*48271%2147483647;return k%100<18?'perde':k%100<30?'cai':null;};
 const ns=Array.from({length:130},(_,i)=>'q'+i),n2=nova(ns);await email.salvarCampanha(ana,n2);await rodar(['concluida'],3000);r.falhar=null;
 igual(disparos().length,antes+1);igual(disparos().at(-1)!.para.map(x=>x.split('@')[0]).sort(),[...ns].sort());igual((await da(n2.id)).numeros.enviados,130);
 relogio+=11*60_000;for(let i=0;i<4;i++)await envio.processarProximo();

 // Disparo sem resposta: não repete. Com o servidor reiniciado no meio, continua certo.
 for(const modo of ['perde','cai'] as const){
  const q=disparos().length,x=nova([modo+'1',modo+'2']);let uma=true;await email.salvarCampanha(ana,x);
  r.falhar=(_,c)=>c.endsWith('/send')&&uma?(uma=false,modo):null;igual((await rodar(['incerto'])).estado,'incerto');envio=criar();igual((await envio.processarProximo()).estado,'incerto');
  relogio+=61_000;await rodar(['concluida']);r.falhar=null;igual(disparos().length,q+1);relogio+=11*60_000;for(let i=0;i<4;i++)await envio.processarProximo();
 }

 // Contato a mais no grupo é tirado antes de disparar.
 const n3=nova(['x1','x2']);await email.salvarCampanha(ana,n3);await rodar(['trabalhou']);
 r.contatos.get(e('estranho'))!.grupos.add([...r.grupos.keys()].at(-1)!);await rodar(['concluida']);igual(disparos().at(-1)!.para.sort(),[e('x1'),e('x2')]);

 // Três dias: uma parte por dia. Pausa segura o resto e, ao retomar tarde, os dias não se juntam.
 const dias=nova(['d1','d2','d3','d4','d5','d6'],{dias:3});await email.salvarCampanha(ana,dias);await rodar(['aguardando_dia']);
 const doDia=()=>recebidos().filter(x=>/^d\d$/.test(x)).length;igual(doDia(),2);relogio+=12*3600_000;await rodar(['aguardando_dia']);igual(doDia(),2);
 await agir(dias.id,'pausar');relogio+=3*86400_000;await rodar(['sem_campanha']);igual(doDia(),2);
 await agir(dias.id,'retomar');await rodar(['aguardando_dia']);igual(doDia(),4);relogio+=21*3600_000;await rodar(['concluida']);igual(doDia(),6);igual(new Set(recebidos()).size,recebidos().length);
 relogio+=11*60_000;for(let i=0;i<8;i++)await envio.processarProximo();igual(r.grupos.size,1);

 // Agendada só sai na hora; cancelada no meio não dispara e limpa o que deixou na Resend.
 const ag=nova(['g1'],{inicio:new Date(Date.now()+relogio+2*86400_000).toISOString()});igual((await email.salvarCampanha(ana,ag)).situacao,'agendada');igual((await envio.processarProximo()).estado,'sem_campanha');
 igual((await email.salvarCampanha(ana,{...ag,versao:(await da(ag.id)).versao,lista:null,idempotencia:randomUUID()})).situacao,'agendada');await agir(ag.id,'cancelar');
 const q=disparos().length,can=nova(['k1','k2']);await email.salvarCampanha(ana,can);for(let i=0;i<5;i++)await envio.processarProximo();igual([...r.campanhas.values()].some(x=>x.status==='draft'),true);
 await agir(can.id,'cancelar');for(let i=0;i<4;i++)await envio.processarProximo();igual([disparos().length,[...r.campanhas.values()].some(x=>x.status==='draft'),r.grupos.size],[q,false,1]);

 // Limite do plano recusado pela Resend para a campanha com o motivo e nada sai.
 const lim=nova(['l1']);await email.salvarCampanha(ana,lim);r.falhar=(_,c)=>c.endsWith('/send')?403:null;igual((await rodar(['pausada'])).codigo,'RESEND_COTA_CONTATOS');r.falhar=null;
 igual([(await da(lim.id)).motivoPausa,(await da(lim.id)).naFila],['RESEND_COTA_CONTATOS',1]);relogio+=31_000;await agir(lim.id,'retomar');await rodar(['concluida']);igual(disparos().length,q+1);

 // Muitas falhas no primeiro dia param o segundo.
 const fs=Array.from({length:60},(_,i)=>'f'+i),ruim=nova(fs,{dias:2});await email.salvarCampanha(ana,ruim);await rodar(['aguardando_dia']);
 const bf=[...r.campanhas.keys()].at(-1)!;for(let i=0;i<3;i++)await retorno('email.bounced',bf,'f'+i,{bounce:{type:'Permanent',subType:'General'}});
 relogio+=25*3600_000;igual((await rodar(['pausada'])).codigo,'FALHAS_ACIMA');igual((await da(ruim.id)).naFila,30);
 // Envio desligado: nada anda.
 ligado=false;igual((await envio.processarProximo()).estado,'desligado');await recusar(()=>agir(ruim.id,'retomar'),'DISPARO_ENVIO_DESLIGADO');await recusar(()=>email.testar(ana,teste),'DISPARO_TESTE_DESLIGADO');igual((await email.painel(ana)).envio,false);
 console.log(`PROVA_DISPAROS_EMAIL_ENVIO_OK ${assercoes} asserções`);
}finally{await dono.query("DELETE FROM atendimento_operacao.woo_pedido WHERE empresa_id='prova-email'").catch(()=>{});await pool.end();await dono.end();}
