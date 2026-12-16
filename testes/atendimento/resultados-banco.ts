// Prova fora do vitest: PostgreSQL local fictício, sem rede externa e sem envio real.
// Aba Resultados: cada número é conferido contra conversas, pedidos e passagens conhecidos.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {Pool} from 'pg';
import {RepositorioOperacaoPg} from '../../src/lib/atendimento/operacao-repositorio-pg';
import {ServicoResultadosOperacao} from '../../src/lib/atendimento/operacao-resultados-servidor';
import {CHAVE_CONFIGURACAO_CHAMADOS} from '../../src/lib/atendimento/operacao-chamado-humano';
import {CHAVE_CONFIGURACAO_DUVIDAS} from '../../src/lib/atendimento/operacao-duvida-consultor';
import {CHAVE_REGRAS_DISPARO} from '../../src/lib/atendimento/operacao-disparos-servidor';
import type {PainelResultados} from '../../src/lib/atendimento/operacao-resultados';
import type {IdentidadeOperacao} from '../../src/lib/atendimento/operacao-tipos';

const endereco=process.env.OPERACAO_BANCO_TESTE??'',url=new URL(endereco);
if(url.protocol!=='postgresql:'||url.pathname!=='/donatella_ensaio_operacao'||!['127.0.0.1','localhost'].includes(url.hostname))throw Error('ENSAIO_ISOLADO_EXIGIDO');
globalThis.fetch=async()=>{throw Error('REDE_EXTERNA_PROIBIDA_NA_PROVA');};
// O preparo usa o dono do banco; a aba usa o papel do serviço. As tabelas novas trazem a permissão
// na própria SQL; as antigas recebem aqui só leitura. A conexão recusa qualquer gravação.
const pool=new Pool({connectionString:endereco,max:2}),leitor=new Pool({connectionString:endereco,max:2,options:'-c role=donatella_operacao_app -c default_transaction_read_only=on'});
const empresaId='ensaio-resultados-'+randomUUID().slice(0,8);
let provas=0;const igual=(a:unknown,b:unknown,m:string)=>{assert.deepEqual(a,b,'PROVA_'+m);provas++;};
const pessoa:IdentidadeOperacao={id:'fixture-ana',nome:'Ana Fictícia',perfilId:'fixture',sessaoVersao:1,permissoes:[],tipo:'usuario'};
/** Quarta-feira, 16/12/2026, 15h em São Paulo. */
const agora=new Date('2026-12-16T18:00:00Z'),sp=(s:string)=>new Date(s+':00-03:00').toISOString();
const servico=(op:{empresa?:string;ficticio?:boolean}={})=>new ServicoResultadosOperacao({repo:new RepositorioOperacaoPg(leitor,(async()=>true) as never,()=>'operacao','/tmp/ensaio-resultados'),empresaId:op.empresa??empresaId,ficticio:op.ficticio,agora:()=>agora});
const painel=(q='periodo=7d',op:Parameters<typeof servico>[0]={})=>servico(op).painel(pessoa,new URLSearchParams(q));
const canal=String(700_000_000+Math.floor(Math.random()*90_000_000));
let contador=0;
async function conversa(telefone:string,o:{estado?:string;ficticia?:boolean;fila?:string;identidade?:string}={}){
 const contato=randomUUID(),id=randomUUID();
 await pool.query('INSERT INTO atendimento_operacao.contato(id,nome,telefone,identidade_canal) VALUES($1,$2,$3,$4)',[contato,'Pessoa fictícia',telefone,o.identidade??`whatsapp:${canal}${++contador}:${telefone}`]);
 await pool.query('INSERT INTO atendimento_operacao.conversa(id,contato_id,estado,ficticia,fila) VALUES($1,$2,$3,$4,$5)',[id,contato,o.estado??'ia',o.ficticia===true,o.fila??'novos']);return id;
}
async function falar(conversaId:string,autor:'cliente'|'ia'|'humano'|'automacao',em:string,o:{estado?:string;nome?:string;tipo?:string;metadados?:object}={}){
 const id=randomUUID();
 await pool.query('INSERT INTO atendimento_operacao.mensagem(id,conversa_id,autor,conteudo,tipo,estado,criada_em,metadados) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',[id,conversaId,autor,'Texto fictício',o.tipo??'text',o.estado??(autor==='cliente'?'recebido':'entregue'),em,JSON.stringify(o.metadados??(o.nome?{autorNome:o.nome}:{}))]);
 await pool.query('UPDATE atendimento_operacao.conversa SET ultima_mensagem_em=greatest(ultima_mensagem_em,$2::timestamptz) WHERE id=$1',[conversaId,em]);return id;
}
async function tarefa(conversaId:string,em:string){const id=randomUUID(),m=await falar(conversaId,'cliente',em);await pool.query("INSERT INTO atendimento_operacao.agente_tarefa(id,empresa_id,conversa_id,mensagem_id,versao_conversa,tarefa,hash) VALUES($1,$2,$3,$4,1,'{}',$5)",[id,empresaId,conversaId,m,'a'.repeat(64)]);return id;}
async function caso(){const id=randomUUID(),letras=Array.from({length:6},()=>'ABCDEFGHJKLMNPQRSTUVWXYZ'[Math.floor(Math.random()*24)]).join('');await pool.query('INSERT INTO atendimento_apoio.casos(empresa_id,id,revisao,conteudo) VALUES($1,$2,1,$3)',[empresaId,id,JSON.stringify({id,empresaId,codigo:'#DNT-'+letras,dedupe:'b'.repeat(64)})]);return id;}
/** A mensagem do cliente entra um minuto antes da passagem. */
async function passar(conversaId:string,em:string,o:{equipe?:string;motivo?:string;estado?:string}={}){
 const t=await tarefa(conversaId,new Date(Date.parse(em)-60000).toISOString()),c=await caso(),estado=o.estado??'assumido';
 await pool.query('INSERT INTO atendimento_operacao.chamado_humano(id,empresa_id,conversa_id,caso_id,tarefa_id,equipe,motivo,resumo,estado,aberto_em,resolvido_em) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',[randomUUID(),empresaId,conversaId,c,t,o.equipe??'comercial',o.motivo??'ORCAMENTO','Resumo fictício',estado,em,estado==='aberto'?null:em]);return {tarefa:t,caso:c};
}
let numero=10_000_000+Math.floor(Math.random()*80_000_000);
async function pedido(telefone:string|null,criado:string,valor:string|null,o:{pago?:string|null;equipe?:boolean|null;status?:string;empresa?:string}={}){
 await pool.query("INSERT INTO atendimento_operacao.woo_historico(empresa_id,external_id,telefone,status,criado_em,modificado_em,valor,itens,lancado_equipe,pago_em) VALUES($1,$2,$3,$4,$5,$5,$6,'[]',$7,$8)",[o.empresa??empresaId,String(++numero),telefone,o.status??'processing',criado,valor,o.equipe===undefined?false:o.equipe,o.pago===undefined?criado:o.pago]);
}
const configurar=(chave:string,conteudo:object)=>pool.query('INSERT INTO atendimento_operacao.configuracao(chave,conteudo) VALUES($1,$2) ON CONFLICT(chave) DO UPDATE SET conteudo=excluded.conteudo',[chave,JSON.stringify(conteudo)]);
const venda=(p:PainelResultados)=>Object.fromEntries(p.vendas.map(v=>[v.caminho,[v.quantidade,v.valor]]));
const tel=(n:number)=>'55119900'+String(10000+n);
try{
 await pool.query("GRANT USAGE ON SCHEMA atendimento_operacao TO donatella_operacao_app");await pool.query('GRANT SELECT ON '+['contato','conversa','mensagem','configuracao','negocio','etapa','agente_consumo'].map(x=>'atendimento_operacao.'+x).join()+' TO donatella_operacao_app');
 // 0. Banco sem nada da empresa: zero, sem erro.
 const vazio=await painel();igual([vazio.vendas.map(v=>v.quantidade),vazio.equipe.respondidas,vazio.donatella.conversas,vazio.donatella.custoUsd,vazio.equipe.desde,vazio.lendoPedidos],[[0,0,0],0,0,'0.00',null,false],'banco_vazio');

 // 1. Vendas. Cada caso vale uma quantia diferente, para achar o erro pelo valor.
 const a=await conversa('551199001001');await falar(a,'cliente',sp('2026-12-14T10:00'));await falar(a,'ia',sp('2026-12-14T10:01'));
 await pedido('5511999001001',sp('2026-12-15T09:00'),'100.00'); // Só a Donatella; telefone com e sem o nono dígito.
 const b=await conversa(tel(2));await falar(b,'cliente',sp('2026-12-13T10:00'));await falar(b,'ia',sp('2026-12-13T10:01'));await falar(b,'humano',sp('2026-12-13T11:00'),{nome:'Bia Fictícia'});
 await pedido(tel(2),sp('2026-12-15T10:00'),'200.10');
 await pedido(tel(3),sp('2026-12-15T11:00'),'400.00',{equipe:true}); // Equipe lançou, sem conversa.
 await pedido(tel(4),sp('2026-12-15T12:00'),'800.00'); // Site sem conversa: fora.
 const velha=await conversa(tel(5));await falar(velha,'cliente',sp('2026-12-01T10:00'));await falar(velha,'ia',sp('2026-12-01T10:01'));
 await pedido(tel(5),sp('2026-12-15T12:00'),'1600.00'); // Conversa de 14 dias antes: fora.
 const depois=await conversa(tel(6));await pedido(tel(6),sp('2026-12-15T12:00'),'3200.00');await falar(depois,'cliente',sp('2026-12-15T12:30'));await falar(depois,'ia',sp('2026-12-15T12:31')); // Conversou só depois: fora.
 const d=await conversa(tel(7));await falar(d,'cliente',sp('2026-12-14T15:00'));await falar(d,'ia',sp('2026-12-14T15:01'));await falar(d,'humano',sp('2026-12-14T15:05'),{estado:'recusado'});await falar(d,'automacao',sp('2026-12-14T15:06'));
 await pedido(tel(7),sp('2026-12-14T16:00'),'6400.00'); // Mensagem recusada da equipe não chegou: continua só a Donatella.
 for(const [n,status] of ['cancelled','refunded','failed','pending','on-hold','trash'].entries())await pedido('5511999001001',sp('2026-12-15T09:0'+n),'99999.00',{status});
 await pedido('5511999001001',sp('2026-12-15T09:30'),'50000.00',{empresa:empresaId+'-outra'});
 // Pago depois de criado: conta no dia do pagamento, com a conversa do meio do caminho.
 const p=await conversa(tel(8));await falar(p,'cliente',sp('2026-12-10T09:00'));await falar(p,'ia',sp('2026-12-10T09:01'));
 await pedido(tel(8),sp('2026-12-05T10:00'),'12800.00',{pago:sp('2026-12-11T10:00')});
 await pedido(tel(3),sp('2026-12-09T10:00'),null,{equipe:true,pago:sp('2026-12-16T09:00')}); // Sem valor informado: conta como zero.
 // O mesmo cliente em duas conversas: vale a última mensagem de cada lado.
 const e1=await conversa(tel(9)),e2=await conversa(tel(9));await falar(e1,'cliente',sp('2026-12-12T09:00'));await falar(e1,'humano',sp('2026-12-12T09:10'),{nome:'Bia Fictícia'});await falar(e2,'cliente',sp('2026-12-13T09:00'));await falar(e2,'ia',sp('2026-12-13T09:01'));
 await pedido(tel(9),sp('2026-12-13T10:00'),'25600.00');
 let r=await painel();
 igual(venda(r),{donatella:[3,'19300.00'],com_equipe:[2,'25800.10'],lancada:[2,'400.00']},'vendas_por_caminho');
 igual(venda(await painel('periodo=personalizado&de=2026-12-15&ate=2026-12-15')),{donatella:[1,'100.00'],com_equipe:[1,'200.10'],lancada:[1,'400.00']},'vendas_no_periodo_escolhido');
 igual(venda(await painel('periodo=personalizado&de=2026-12-01&ate=2026-12-08')),{donatella:[0,'0.00'],com_equipe:[0,'0.00'],lancada:[0,'0.00']},'conta_no_pagamento_e_nao_na_criacao');
 igual([r.donatella.conversas,r.donatella.semEquipe],[6,5],'conversas_da_donatella');

 // 2. Contatos internos e conversas fictícias não entram em nenhuma conta.
 await configurar(CHAVE_REGRAS_DISPARO,{numerosEquipe:['5511988880001']});await configurar(CHAVE_CONFIGURACAO_CHAMADOS,{telefones:{comercial:'5511988880002',suporte:'',gestor:''}});await configurar(CHAVE_CONFIGURACAO_DUVIDAS,{telefone:'5511988880003'});
 for(const [t,o] of [['551188880001',{}],['5511988880002',{}],['551188880003',{}],[tel(10),{fila:'apoio_interno'}],[tel(11),{ficticia:true}]] as const){
  const c=await conversa(t,{estado:'humano',...o});await falar(c,'cliente',sp('2026-12-15T03:00'));await falar(c,'ia',sp('2026-12-15T03:01'));await falar(c,'humano',sp('2026-12-15T03:02'));await passar(c,sp('2026-12-15T03:05'));await pedido(t,sp('2026-12-15T04:00'),'70000.00');
 }
 const interno=await painel();igual([venda(interno),interno.donatella.conversas,interno.agora.comEquipe,interno.equipe.semResposta+interno.equipe.respondidas,interno.horas[3]],[venda(r),6,0,0,{aberto:0,fora:0}],'internos_e_ficticios_fora');
 await pool.query('DELETE FROM atendimento_operacao.chamado_humano WHERE empresa_id=$1',[empresaId]);

 // 3. Passagens para a equipe.
 const q=(n:number)=>conversa(tel(n),{estado:'humano'});
 const c1=await q(21);await passar(c1,sp('2026-12-14T17:50'));await falar(c1,'humano',sp('2026-12-14T17:55'),{estado:'recusado',nome:'Bia Fictícia'});await falar(c1,'automacao',sp('2026-12-14T17:56'));await falar(c1,'ia',sp('2026-12-14T17:57'));await falar(c1,'humano',sp('2026-12-15T08:10'),{nome:'Bia Fictícia'});
 const c2=await q(22);await passar(c2,sp('2026-12-15T10:00'),{equipe:'suporte',motivo:'RECLAMACAO',estado:'encerrado'});await falar(c2,'humano',sp('2026-12-15T10:04'),{nome:'Caio Fictício'});await falar(c2,'humano',sp('2026-12-15T10:30'),{nome:'Bia Fictícia'});
 // Duas passagens na mesma conversa: a resposta da segunda não vale para a primeira.
 const c3=await q(23);await passar(c3,sp('2026-12-14T10:00'),{motivo:'ALERGIA',estado:'expirado'});await passar(c3,sp('2026-12-15T11:00'),{motivo:'HUMANO_SOLICITADO'});await falar(c3,'humano',sp('2026-12-15T13:00'),{nome:'Bia Fictícia'});
 const c4=await q(24);await passar(c4,sp('2026-12-16T14:38'),{estado:'aberto'});
 // O consultor respondeu tarde e a Donatella retomou: a equipe escrever depois não muda isso.
 const c5=await conversa(tel(25)),x5=await passar(c5,sp('2026-12-15T14:00'),{equipe:'suporte',motivo:'RESPOSTA_REDIGIDA_SEM_FUNDAMENTO',estado:'encerrado'});await falar(c5,'ia',sp('2026-12-15T14:01'));
 const resposta=await falar(await conversa('5511988880003'),'cliente',sp('2026-12-15T14:20'));
 await pool.query("INSERT INTO atendimento_operacao.duvida_consultor(id,empresa_id,caso_id,conversa_id,tarefa_id,motivo,estado,resposta_mensagem_id,resposta_texto,respondida_em,chamado_em,criada_em) VALUES($1,$2,$3,$4,$5,'FALTA_INFORMACAO','concluida',$6,'Resposta fictícia',$7,$8,$8)",[randomUUID(),empresaId,x5.caso,c5,x5.tarefa,resposta,sp('2026-12-15T14:20'),sp('2026-12-15T14:00')]);
 await falar(c5,'ia',sp('2026-12-15T14:21'));await falar(c5,'humano',sp('2026-12-15T16:00'),{nome:'Caio Fictício'});
 // Mais de uma semana depois já é outro assunto.
 const c6=await q(26);await passar(c6,sp('2026-12-01T10:00'),{estado:'expirado'});await falar(c6,'humano',sp('2026-12-10T10:00'),{nome:'Bia Fictícia'});
 r=await painel();
 igual(r.equipe,{respondidas:3,semResposta:1,aguardando:1,retomadas:1,tempoTipicoMin:20,dentroDaMeta:2,faixas:[1,0,1,0,1],pessoas:[{nome:'Bia Fictícia',respostas:2,tempoTipicoMin:70},{nome:'Caio Fictício',respostas:1,tempoTipicoMin:4}],desde:sp('2026-12-01T10:00')},'tempo_de_resposta');
 igual([r.agora.esperando,r.agora.esperaMaisAntigaMin,r.agora.comEquipe],[1,22,5],'agora');
 igual(Object.fromEntries(r.donatella.motivos.map(m=>[m.nome,m.quantidade])),{'Orçamento ou empresa':2,'Alergia ou restrição':1,'Cliente pediu uma pessoa':1,'Pedido em andamento':1,'Reclamação':1},'motivos');
 const antigo=await painel('periodo=personalizado&de=2026-12-01&ate=2026-12-02');igual([antigo.equipe.semResposta,antigo.equipe.respondidas,antigo.agora.esperando],[1,0,1],'periodo_antigo_mantem_o_agora');
 igual([r.donatella.conversas,r.donatella.semEquipe],[8,5],'passagem_tira_do_resolvido_sozinha');

 // 4. Horas: uma chegada por conversa e por dia; reação não conta.
 const h=await conversa(tel(31));await falar(h,'cliente',sp('2026-12-12T07:15'));await falar(h,'cliente',sp('2026-12-12T07:45'));await falar(h,'cliente',sp('2026-12-14T07:15'));await falar(h,'cliente',sp('2026-12-15T07:15'),{tipo:'unsupported',metadados:{projecaoRecebida:{formato:'reaction'}}});
 igual((await painel()).horas[7],{aberto:0,fora:2},'uma_chegada_por_dia');

 // 5. Custo: tokens informados no período, pelo preço de cada modelo.
 const consumo=async(n:number,em:string,modelo:string,v:object)=>pool.query("INSERT INTO atendimento_operacao.agente_consumo(id,tarefa_id,empresa_id,configuracao_versao,operacao,chamada,provedor,modelo,resultado,consumo,hash,criada_em) VALUES($1,$2,$3,1,'inferencia',$4,'anthropic',$5,'concluida',$6,$7,$8)",[randomUUID(),x5.tarefa,empresaId,n,modelo,JSON.stringify(v),'c'.repeat(64),em]);
 await consumo(1,sp('2026-12-15T10:00'),'claude-sonnet-4-5',{observado:true,tokensEntrada:100000,tokensSaida:10000,tokensCacheLeitura:1000000,tokensCacheGravacao:40000}); // 0,30 + 0,15 + 0,30 + 0,15
 await consumo(2,sp('2026-12-15T10:00'),'claude-sonnet-5-5',{observado:true,tokensEntrada:500000,tokensSaida:25000}); // 1,00 + 0,25
 await consumo(3,sp('2026-12-15T10:00'),'claude-sonnet-5-5',{observado:false});await consumo(4,sp('2026-12-01T10:00'),'claude-sonnet-5-5',{observado:true,tokensEntrada:5000000,tokensSaida:0});
 igual((await painel()).donatella.custoUsd,'2.15','custo_em_dolar');

 // 6. Orçamentos abertos no Pipeline.
 const antes=(await painel()).agora.orcamentos,etapa=(await pool.query("SELECT id FROM atendimento_operacao.etapa WHERE chave='orcamento'")).rows[0].id,outraEtapa=(await pool.query("SELECT id FROM atendimento_operacao.etapa WHERE chave='perdido'")).rows[0].id,negocios:string[]=[];
 for(const [e,valor,conv] of [[etapa,'1500.50',null],[etapa,null,c4],[outraEtapa,'9000',null]] as const){const id=randomUUID();negocios.push(id);await pool.query('INSERT INTO atendimento_operacao.negocio(id,titulo,etapa_id,valor,conversa_id) VALUES($1,$2,$3,$4,$5)',[id,'Orçamento fictício',e,valor,conv]);}
 const o=(await painel()).agora.orcamentos;igual([o.quantidade-antes.quantidade,(Number(o.valor)-Number(antes.valor)).toFixed(2)],[2,'1500.50'],'orcamentos_abertos');
 await pool.query('DELETE FROM atendimento_operacao.negocio WHERE id=ANY($1::uuid[])',[negocios]);

 // 7. Enquanto a loja é lida, a tela sabe que as vendas estão incompletas.
 await pool.query("INSERT INTO atendimento_operacao.woo_historico_carga(empresa_id,versao_campos,concluida_em) VALUES($1,1,now())",[empresaId]);igual((await painel()).lendoPedidos,true,'campos_antigos');
 await pool.query('UPDATE atendimento_operacao.woo_historico_carga SET versao_campos=2,concluida_em=NULL WHERE empresa_id=$1',[empresaId]);igual((await painel()).lendoPedidos,true,'releitura_em_curso');
 await pool.query('UPDATE atendimento_operacao.woo_historico_carga SET concluida_em=now() WHERE empresa_id=$1',[empresaId]);igual((await painel()).lendoPedidos,false,'releitura_terminada');

 // 8. Ensaio: só as conversas fictícias. Permissão: sem ela, nada é lido.
 const ensaio=await painel('periodo=7d',{ficticio:true});igual([ensaio.donatella.conversas>=1,ensaio.equipe.respondidas],[true,0],'ensaio_separado');
 const negado=new ServicoResultadosOperacao({repo:new RepositorioOperacaoPg(leitor,(async(_i:unknown,acao:string)=>acao!=='configuracao.visualizar') as never,()=>'operacao','/tmp/ensaio-resultados'),empresaId});await assert.rejects(negado.painel(pessoa,new URLSearchParams('periodo=7d')),/OPERACAO_ACESSO_NEGADO/);provas++;

 // 9. Nada do cliente sai para a tela, e a conexão da aba é mesmo só de leitura.
 const texto=JSON.stringify(await painel('periodo=30d'));igual(/Pessoa fictícia|Texto fictício|Resumo fictício|5511\d{8}/.test(texto),false,'sem_dado_de_cliente');
 await assert.rejects(leitor.query("UPDATE atendimento_operacao.woo_historico SET status=status WHERE empresa_id=$1",[empresaId]),/read-only transaction/);provas++;

 // 10. Volume de um ano: 12 mil conversas, 360 mil mensagens e 9 mil pedidos. O limite do banco é 10 segundos.
 await pool.query(`WITH n AS (SELECT n,gen_random_uuid() contato,gen_random_uuid() conversa,'55119'||(80000000+n)::text tel,timestamptz '2025-12-20'+n*interval '43 minutes' em FROM generate_series(1,12000) n),
  ct AS (INSERT INTO atendimento_operacao.contato(id,nome,telefone,identidade_canal) SELECT contato,'Volume',tel,'whatsapp:'||$1||'9:'||tel FROM n RETURNING id),
  cv AS (INSERT INTO atendimento_operacao.conversa(id,contato_id,estado,ultima_mensagem_em) SELECT conversa,contato,'ia',em+interval '10 days' FROM n RETURNING id),
  pd AS (INSERT INTO atendimento_operacao.woo_historico(empresa_id,external_id,telefone,status,criado_em,modificado_em,valor,itens,lancado_equipe,pago_em) SELECT $2,(95000000+n)::text,tel,'completed',em+interval '6 days',em,350,'[]',n%9=0,em+interval '6 days' FROM n WHERE n%4<>0 RETURNING 1)
  INSERT INTO atendimento_operacao.mensagem(id,conversa_id,autor,conteudo,tipo,estado,criada_em) SELECT gen_random_uuid(),conversa,(ARRAY['cliente','ia','cliente','ia','humano'])[k%5+1],repeat('x',200),'text','entregue',em+k*interval '8 hours' FROM n CROSS JOIN generate_series(1,30) k`.replace(/^ {2}/gm,' '),[canal,empresaId]).catch(e=>{throw Error('VOLUME_'+e.message);});
 await pool.query('ANALYZE');const tempos:Record<string,number>={};
 for(const t of ['periodo=hoje','periodo=7d','periodo=30d','periodo=personalizado&de=2025-12-20&ate=2026-12-16']){const i=performance.now(),v=await painel(t);tempos[t.slice(8,22)]=Math.round(performance.now()-i);if(t.includes('ate='))igual(v.vendas.reduce((s,x)=>s+x.quantidade,0)>8000,true,'volume_contado');}
 igual(Object.values(tempos).every(t=>t<6000),true,'volume_dentro_do_tempo '+JSON.stringify(tempos));
 console.log(JSON.stringify({fase:'resultados',provas,tempos,enviosExternos:0,inferencias:0}));
}catch(e){console.error(JSON.stringify({fase:'resultados_falhou',provas,erro:e instanceof Error?e.message.slice(0,1500):'?'}));process.exitCode=1;}finally{await pool.end();await leitor.end();}
