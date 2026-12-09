import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {Pool} from 'pg';
import {respostasEquipeTx} from '../../src/lib/atendimento/operacao-agente';

/** Prova no banco fictício local: a consulta que acha o que a equipe respondeu depois de
 * cada dúvida. Tudo roda numa transação desfeita no fim; nada fica gravado. Textos fictícios. */
const endereco=process.env.OPERACAO_BANCO_TESTE??'',url=new URL(endereco);
if(url.protocol!=='postgresql:'||url.pathname!=='/donatella_ensaio_operacao'||!['127.0.0.1','localhost'].includes(url.hostname))throw Error('ENSAIO_ISOLADO_EXIGIDO');
const pool=new Pool({connectionString:endereco,max:1}),tx=await pool.connect();
let assercoes=0;const igual=(a:unknown,b:unknown,m?:string)=>{assert.deepEqual(a,b,m);assercoes++;};
try{
 await tx.query('BEGIN');
 const contato=randomUUID(),conversa=randomUUID(),outra=randomUUID(),base=Date.parse('2026-12-09T12:00:00.000Z');
 const em=(s:number)=>new Date(base+s*1000).toISOString();
 await tx.query("INSERT INTO atendimento_operacao.contato(id,nome,telefone) VALUES($1,'Cliente Fictícia','5511900000000')",[contato]);
 for(const id of [conversa,outra])await tx.query("INSERT INTO atendimento_operacao.conversa(id,contato_id,estado,ficticia) VALUES($1,$2,'humano',true)",[id,contato]);
 const mensagem=async(conversaId:string,autor:string,conteudo:string,segundos:number,extra:{tipo?:string;estado?:string;autorNome?:string}={})=>tx.query('INSERT INTO atendimento_operacao.mensagem(id,conversa_id,autor,conteudo,tipo,estado,criada_em,metadados) VALUES($1,$2,$3,$4,$5,$6,$7,$8::jsonb)',[randomUUID(),conversaId,autor,conteudo,extra.tipo??'text',extra.estado??'enviado',em(segundos),JSON.stringify(extra.autorNome?{autorNome:extra.autorNome}:{})]);
 await mensagem(conversa,'cliente','Preciso guardar na geladeira?',0);
 await mensagem(conversa,'humano','Boa tarde!',60,{autorNome:'Ana Exemplo'});
 await mensagem(conversa,'humano','Seria importante deixar tudo na geladeira, menos o pão de queijo.',120,{autorNome:'Ana Exemplo'});
 await mensagem(conversa,'humano','→ Grazing para 10: https://exemplo.invalid/produto',180,{autorNome:'Ana Exemplo'});
 await mensagem(conversa,'ia','Texto da Donatella que não conta.',190);
 await mensagem(conversa,'humano','Mensagem modelo que não conta para nada aqui.',200,{tipo:'template'});
 await mensagem(conversa,'humano','Mensagem recusada pela Meta que não conta.',210,{estado:'recusado'});
 await mensagem(conversa,'humano','Tire 30 minutos antes de servir, em local arejado.',240,{autorNome:'Ana Exemplo'});
 await mensagem(conversa,'humano','Resposta de outro dia que não conta mais.',25*3600,{autorNome:'Ana Exemplo'});
 await mensagem(outra,'humano','Me chama no (11) 98888-7777 que eu explico tudo.',60,{autorNome:'Ana Exemplo'});
 const caso=(conversaId:string,segundos:number)=>({id:randomUUID(),conversaId,criadaEm:em(segundos)});
 const a=caso(conversa,1),b=caso(outra,1),c=caso(conversa,26*3600),invalido={id:'caso-ficticio',conversaId:conversa,criadaEm:em(1)};
 const r=await respostasEquipeTx(tx,[a,b,c,invalido]);
 igual(Object.keys(r),[a.id],'só a dúvida com resposta útil, sem dado pessoal, recebe proposta');
 igual(r[a.id],{texto:'Seria importante deixar tudo na geladeira, menos o pão de queijo.\nTire 30 minutos antes de servir, em local arejado.',autorNome:'Ana Exemplo',em:em(120)});
 igual(await respostasEquipeTx(tx,[]),{});
}finally{await tx.query('ROLLBACK');tx.release();await pool.end();}
console.log(JSON.stringify({ensaio:'resposta-equipe',assercoes,bancoFicticio:true,gravado:false}));
