import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {Pool} from 'pg';
import {RepositorioOperacaoPg} from '../../src/lib/atendimento/operacao-repositorio-pg';
import {ServicoDisparosOperacao} from '../../src/lib/atendimento/operacao-disparos-servidor';
import {EnvioDisparos,IDENTIDADE_DISPAROS,type NumeroMetaDisparo} from '../../src/lib/atendimento/operacao-disparos-envio';
import {REGRAS_DISPARO_PADRAO,chaveTelefoneDisparo,type ListaDisparo} from '../../src/lib/atendimento/operacao-disparos';
import type {AcaoOperacao,IdentidadeOperacao} from '../../src/lib/atendimento/operacao-tipos';

// Prova da edição de campanhas da Central de Disparos no banco fictício: rascunho e agendada
// mudam sem cancelar, a lista nova troca os contatos, o teste só é pedido de novo quando o
// template muda, e campanha que já começou não muda. Nada sai para a Meta; telefones fictícios.
const url=new URL(process.env.OPERACAO_BANCO_TESTE??'');
if(url.protocol!=='postgresql:'||url.pathname!=='/donatella_ensaio_operacao'||!['127.0.0.1','localhost'].includes(url.hostname))throw Error('ENSAIO_ISOLADO_EXIGIDO');
const pool=new Pool({connectionString:url.href,max:6}),direitos=new Set<AcaoOperacao>(['configuracao.visualizar','configurar']);
const ana:IdentidadeOperacao={id:'fixture-editar-ana',nome:'Ana Fictícia',perfilId:'fixture',sessaoVersao:1,permissoes:[],tipo:'usuario'};
const bia:IdentidadeOperacao={id:'fixture-editar-bia',nome:'Bia Fictícia',perfilId:'fixture',sessaoVersao:1,permissoes:[],tipo:'usuario'};
let assercoes=0,enviosExternos=0;
globalThis.fetch=async()=>{enviosExternos++;throw Error('ENVIO_EXTERNO_PROIBIDO');};
const autorizar=async(i:IdentidadeOperacao,a:AcaoOperacao)=>i.id===ana.id?direitos.has(a):i.id===bia.id?a==='configuracao.visualizar':i.id===IDENTIDADE_DISPAROS.id&&i.tipo==='automacao'&&['atender','mensagens.adicionar'].includes(a);
const repo=new RepositorioOperacaoPg(pool,autorizar,()=>'operacao','/tmp/disparos-ficticios',undefined,undefined,'humano',{numeroId:'1234567',wabaId:'7654321',ficticio:false});
const numero:NumeroMetaDisparo={qualidade:'alta',limiteDia:250,limiteConhecido:true,conferidoEm:null};
const fetcher=(async()=>{enviosExternos++;throw Error('FETCH_INESPERADO');}) as typeof fetch;
const envio=new EnvioDisparos({repo,ligado:()=>true,numero:()=>numero,meta:{token:'token-ficticio',numeroId:'1234567',versao:'v21.0'},fetcher});
const disparos=new ServicoDisparosOperacao({repo,numero:()=>'+55 00 0000-0000',envio});
const igual=(a:unknown,b:unknown)=>{assert.deepEqual(a,b);assercoes++;},recusar=async(f:()=>Promise<unknown>,codigo:string)=>{await assert.rejects(f,new RegExp(codigo));assercoes++;};
const q=(sql:string,v:unknown[]=[])=>pool.query(sql,v);
const um=async(sql:string,v:unknown[]=[])=>(await q(sql,v)).rows[0];
const tel=(n:number)=>'551196200'+String(n).padStart(4,'0');
const lista=(nome:string,ns:number[]):ListaDisparo=>({nome,contatos:ns.map(n=>({telefone:tel(n),nome:'Cliente '+n})),invalidos:0,repetidos:0});
/** Chave do contato na campanha: o telefone sem o nono dígito. */
const ks=(...ns:number[])=>ns.map(n=>chaveTelefoneDisparo(tel(n)));
const chaves=async(id:string)=>(await q('SELECT chave FROM atendimento_operacao.disparo_contato WHERE campanha_id=$1 ORDER BY posicao',[id])).rows.map(r=>r.chave as string);
const campanha=async(id:string)=>await um('SELECT nome,situacao,versao::int,modelo_id,modelo_nome,variavel,ritmo,lista_nome,linhas,exclusoes,inicio,iniciada_por,qualidade_inicio FROM atendimento_operacao.disparo_campanha WHERE id=$1',[id]);
const daqui=(horas:number)=>new Date(Date.now()+horas*3600000).toISOString();
const base=(id:string,versao:number,extra:Record<string,unknown>={})=>({id,versao,nome:'Natal fictício',lista:null,modeloId:'m-natal',variavel:'primeiro_nome',quemResponde:'donatella',inicio:null,ritmo:30,enviar:false,confirmacao:0,idempotencia:randomUUID(),...extra});
const nova=(id:string,l:ListaDisparo)=>{const {versao:_,...resto}=base(id,0,{lista:l});return resto;};

try{
 // A SQL 051 dá ao app o direito de apagar contatos; sem ela a troca de lista falharia na VPS.
 igual((await um("SELECT has_table_privilege('donatella_operacao_app','atendimento_operacao.disparo_contato','DELETE') d")).d,true);
 const regras={...REGRAS_DISPARO_PADRAO,dias:'todos' as const,inicio:6,fim:23,numerosEquipe:[tel(90)]};
 await disparos.salvarRegras(ana,{regras,versao:0,idempotencia:randomUUID()});
 for(const [id,nome] of [['m-natal','natal_ficticio'],['m-ano-novo','ano_novo_ficticio']])
  await q("INSERT INTO atendimento_operacao.modelo(id,nome,idioma,estado,componentes,categoria) VALUES($1,$2,'pt_BR','APPROVED',$3::jsonb,'MARKETING')",[id,nome,JSON.stringify([{type:'BODY',text:'Oi {{1}}! Temos novidades.',example:{body_text:[['Maria']]}}])]);

 // Rascunho com três contatos.
 const id=randomUUID();
 igual(await disparos.salvarCampanha(ana,nova(id,lista('lista-a.csv',[1,2,3]))),{id,versao:1,situacao:'rascunho'});
 igual(await chaves(id),ks(1,2,3));

 // Quem só vê a central não edita.
 await recusar(()=>disparos.editarCampanha(bia,base(id,1,{nome:'Outro nome'})),'RECUSAD|ACESSO|PERMISS');

 // Rascunho: muda nome, ritmo e variável sem lista nova; os contatos ficam.
 igual(await disparos.editarCampanha(ana,base(id,1,{nome:'Natal fictício 2',ritmo:20,variavel:'texto_fixo'})),{id,versao:2,situacao:'rascunho'});
 const r2=await campanha(id);
 igual([r2.nome,r2.ritmo,r2.variavel,r2.lista_nome,r2.linhas],['Natal fictício 2',20,'texto_fixo','lista-a.csv',3]);
 igual(await chaves(id),ks(1,2,3));

 // Versão velha é conflito; o mesmo pedido repetido devolve o mesmo resultado.
 await recusar(()=>disparos.editarCampanha(ana,base(id,1)),'DISPARO_CAMPANHA_CONFLITO');
 const repetido=base(id,2,{nome:'Natal fictício 3'});
 igual(await disparos.editarCampanha(ana,repetido),{id,versao:3,situacao:'rascunho'});
 igual(await disparos.editarCampanha(ana,repetido),{id,versao:3,situacao:'rascunho'});

 // Lista nova troca os contatos, na ordem dela, e a equipe interna sai.
 igual(await disparos.editarCampanha(ana,base(id,3,{lista:lista('lista-b.csv',[3,4,5,90,6])})),{id,versao:4,situacao:'rascunho'});
 igual(await chaves(id),ks(3,4,5,6));
 const r4=await campanha(id);
 igual([r4.lista_nome,r4.linhas,r4.exclusoes],['lista-b.csv',5,[{motivo:'equipe_interna',quantidade:1}]]);
 // Lista em que ninguém recebe é recusada e nada muda.
 await recusar(()=>disparos.editarCampanha(ana,base(id,4,{lista:lista('so-equipe.csv',[90])})),'DISPARO_SEM_CONTATOS_INVALIDO');
 igual(await chaves(id),ks(3,4,5,6));

 // Agendar pela edição pede o teste do template e o número certo de contatos.
 const agendar=(v:number,extra:Record<string,unknown>={})=>base(id,v,{enviar:true,inicio:daqui(48),confirmacao:4,...extra});
 await recusar(()=>disparos.editarCampanha(ana,agendar(4)),'DISPARO_TESTE_PENDENTE_INVALIDO');
 await disparos.testar(ana,{modeloId:'m-natal',variavel:'primeiro_nome',telefone:tel(90),idempotencia:randomUUID()});
 await recusar(()=>disparos.editarCampanha(ana,agendar(4,{confirmacao:5})),'DISPARO_CONFIRMACAO_INVALIDA');
 const ag=await disparos.editarCampanha(ana,agendar(4)) as {versao:number;situacao:string};
 igual(ag.situacao,'agendada');
 const r5=await campanha(id);
 igual([r5.situacao,r5.iniciada_por,r5.qualidade_inicio,Date.parse(r5.inicio)>Date.now()+47*3600000],['agendada',ana.id,'alta',true]);

 // O teste vence (mais de 24 h). Agendada que mantém template e variável muda data, nome,
 // ritmo e lista sem teste novo, e continua agendada.
 await q("UPDATE atendimento_operacao.disparo_teste SET em=now()-interval '30 hours'");
 const ag2=await disparos.editarCampanha(ana,agendar(ag.versao,{nome:'Natal fictício | Lista 2',inicio:daqui(72),ritmo:40,lista:lista('lista-c.csv',[7,8,9]),confirmacao:3})) as {versao:number;situacao:string};
 igual(ag2.situacao,'agendada');
 const r6=await campanha(id);
 igual([r6.nome,r6.ritmo,r6.lista_nome,r6.situacao,Date.parse(r6.inicio)>Date.now()+71*3600000],['Natal fictício | Lista 2',40,'lista-c.csv','agendada',true]);
 igual(await chaves(id),ks(7,8,9));

 // Trocar o template (ou a variável) de uma agendada pede o teste de novo; a recusa não muda nada.
 await recusar(()=>disparos.editarCampanha(ana,agendar(ag2.versao,{modeloId:'m-ano-novo',confirmacao:3})),'DISPARO_TESTE_PENDENTE_INVALIDO');
 await recusar(()=>disparos.editarCampanha(ana,agendar(ag2.versao,{variavel:'texto_fixo',confirmacao:3})),'DISPARO_TESTE_PENDENTE_INVALIDO');
 const r7=await campanha(id);
 igual([r7.modelo_id,r7.situacao,r7.versao,r7.lista_nome],['m-natal','agendada',ag2.versao,'lista-c.csv']);
 await disparos.testar(ana,{modeloId:'m-ano-novo',variavel:'primeiro_nome',telefone:tel(90),idempotencia:randomUUID()});
 const ag3=await disparos.editarCampanha(ana,agendar(ag2.versao,{modeloId:'m-ano-novo',confirmacao:3})) as {versao:number;situacao:string};
 igual([ag3.situacao,(await campanha(id)).modelo_nome],['agendada','ano_novo_ficticio']);

 // Sem enviar, a agendada sai da agenda e volta a rascunho.
 const rasc=await disparos.editarCampanha(ana,base(id,ag3.versao,{modeloId:'m-ano-novo',inicio:daqui(72)})) as {versao:number;situacao:string};
 igual(rasc.situacao,'rascunho');
 const r8=await campanha(id);
 igual([r8.situacao,r8.iniciada_por,r8.qualidade_inicio],['rascunho',null,null]);
 igual((await envio.processarProximo()).estado,'sem_campanha');

 // Agendada de novo; quando a hora chega, o laço começa o envio e a edição passa a ser recusada.
 const ag4=await disparos.editarCampanha(ana,agendar(rasc.versao,{modeloId:'m-ano-novo',confirmacao:3})) as {versao:number;situacao:string};
 igual(ag4.situacao,'agendada');
 await q("UPDATE atendimento_operacao.disparo_campanha SET inicio=now()-interval '1 minute' WHERE id=$1",[id]);
 await envio.processarProximo();
 const r9=await campanha(id);
 igual(r9.situacao,'enviando');
 await recusar(()=>disparos.editarCampanha(ana,base(id,r9.versao,{modeloId:'m-ano-novo'})),'DISPARO_EDICAO_INVALIDA');
 igual(await chaves(id),ks(7,8,9));

 // Cancelada também não muda.
 const id2=randomUUID();
 await disparos.salvarCampanha(ana,nova(id2,lista('lista-d.csv',[11])));
 await disparos.agir(ana,{id:id2,acao:'cancelar',versao:1,idempotencia:randomUUID()});
 await recusar(()=>disparos.editarCampanha(ana,base(id2,2)),'DISPARO_EDICAO_INVALIDA');
 await recusar(()=>disparos.editarCampanha(ana,base(randomUUID(),1)),'DISPARO_CAMPANHA_AUSENTE');

 // Cada edição fica na auditoria, com quem fez.
 const auditoria=(await q("SELECT acao,autor_id FROM atendimento_operacao.auditoria WHERE entidade_id=$1 AND acao='disparos_campanha_editar'",[id])).rows;
 igual(auditoria.length>=8&&auditoria.every(a=>a.autor_id===ana.id),true);
 igual(enviosExternos,0);
 console.log(`PROVA_DISPAROS_EDITAR_OK ${assercoes} asserções`);
}finally{await pool.end();}
