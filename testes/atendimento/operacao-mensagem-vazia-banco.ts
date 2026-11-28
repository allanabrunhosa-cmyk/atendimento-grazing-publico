import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtemp} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Pool} from 'pg';
import {RepositorioOperacaoPg,materializarEventoOperacao} from '../../src/lib/atendimento/operacao-repositorio-pg';
import type {EventoRecebido} from '../../src/lib/atendimento/webhook';
// Mensagem que a Meta entrega sem tipo nem conteúdo (131051): fica no histórico,
// mas não reabre conversa encerrada nem conta como pendência de resposta.
// Executar somente na base nova do ensaio.
const conexao=process.env.OPERACAO_BANCO_TESTE;
if(!conexao)throw Error('ENSAIO_BANCO_EXIGIDO');
const destino=new URL(conexao);
if(destino.protocol!=='postgresql:'||destino.pathname!=='/donatella_ensaio_operacao'||!['localhost','127.0.0.1'].includes(destino.hostname))throw Error('ENSAIO_DESTINO_RECUSADO');
const pool=new Pool({connectionString:conexao,max:4});
let assercoes=0,avisosIA=0,contador=0;const conferir=(v:unknown,rotulo:string)=>{assert.ok(v,rotulo);assercoes++;};
const numero='123456789';
const repo=new RepositorioOperacaoPg(pool,async()=>true,()=>'operacao',await mkdtemp(join(tmpdir(),'vazia-ficticia-')),async()=>{avisosIA++;},undefined,'humano',{numeroId:numero});
const sons:boolean[]=[];const notificar=repo.notificarChat.bind(repo);
repo.notificarChat=(async(tx:Parameters<typeof notificar>[0],nova?:boolean)=>{sons.push(nova===true);return notificar(tx,nova);}) as typeof repo.notificarChat;
const segundos=()=>String(Math.floor(Date.now()/1000)-60+contador++);
const evento=(telefone:string,item:Record<string,unknown>):EventoRecebido=>({chave:randomUUID(),tipo:'mensagem',waba:'1',numero,conteudo:{field:'messages',metadata:null,contacts:[{wa_id:telefone,profile:{name:'Contato fictício'}}],item:{id:'wamid.vazia'+randomUUID().replace(/-/g,''),from:telefone,timestamp:segundos(),...item}}} as unknown as EventoRecebido);
const vazia={type:'unsupported',unsupported:{type:'unknown',raw_type:'unknown'},errors:[{code:131051,title:'Message type unknown'}]};
const texto={type:'text',text:{body:'Texto fictício'}};
const conversa=async(id:string)=>(await pool.query('SELECT estado,versao FROM atendimento_operacao.conversa WHERE id=$1',[id])).rows[0];
const pendencias=async(id:string)=>{const tx=await pool.connect();try{const c=await repo.conversa(tx,id,false,true,'fixture-leitor');return {pendentes:Number(c.pendentes_resposta),naoLidas:Number(c.nao_lidas)};}finally{tx.release();}};
const mensagens=async(id:string)=>Number((await pool.query('SELECT count(*) n FROM atendimento_operacao.mensagem WHERE conversa_id=$1',[id])).rows[0].n);
try{
 const telefone=String(5511900100000+Math.floor(Math.random()*899999));
 // Conversa aberta: texto conta como pendência; a mensagem vazia não.
 let r=await materializarEventoOperacao(repo,evento(telefone,texto)) as {conversaId:string};const id=r.conversaId;
 conferir((await pendencias(id)).pendentes===1&&sons.at(-1)===true,'texto vira pendência e toca o aviso');
 await materializarEventoOperacao(repo,evento(telefone,vazia));
 let p=await pendencias(id);
 conferir(p.pendentes===1&&p.naoLidas===1&&await mensagens(id)===2,'vazia fica no histórico sem somar pendência nem não lida');
 conferir(sons.at(-1)===false,'vazia não toca o aviso de nova mensagem');
 // Conversa encerrada: a vazia não reabre; o texto reabre.
 await pool.query("UPDATE atendimento_operacao.conversa SET estado='encerrada' WHERE id=$1",[id]);
 const versao=Number((await conversa(id)).versao);
 r=await materializarEventoOperacao(repo,evento(telefone,vazia)) as {conversaId:string};
 conferir(r.conversaId===id&&(await conversa(id)).estado==='encerrada'&&await mensagens(id)===3,'vazia não reabre a conversa encerrada e fica registrada nela');
 conferir(Number((await conversa(id)).versao)===versao+1,'versão avança para a tela atualizar');
 await materializarEventoOperacao(repo,evento(telefone,{type:'unsupported',unsupported:{type:'album'},errors:[{code:131051}]}));
 conferir((await conversa(id)).estado!=='encerrada','álbum continua reabrindo: as mídias chegam em seguida');
 await pool.query("UPDATE atendimento_operacao.conversa SET estado='encerrada' WHERE id=$1",[id]);
 await materializarEventoOperacao(repo,evento(telefone,texto));
 conferir((await conversa(id)).estado!=='encerrada'&&sons.at(-1)===true,'texto reabre a conversa');
 // Conversa com a IA: a vazia não aciona o agente.
 await pool.query("UPDATE atendimento_operacao.conversa SET estado='ia' WHERE id=$1",[id]);const antes=avisosIA;
 await materializarEventoOperacao(repo,evento(telefone,vazia));conferir(avisosIA===antes,'vazia não aciona a IA');
 await materializarEventoOperacao(repo,evento(telefone,texto));conferir(avisosIA===antes+1,'texto aciona a IA');
 // Primeiro contato só com mensagem vazia: conversa nasce sem pendência.
 const novo=String(5511900100000+Math.floor(Math.random()*899999)+1000000);
 r=await materializarEventoOperacao(repo,evento(novo,vazia)) as {conversaId:string};p=await pendencias(r.conversaId);
 conferir(p.pendentes===0&&p.naoLidas===0&&await mensagens(r.conversaId)===1,'contato novo com mensagem vazia não gera pendência');
 console.log(JSON.stringify({ensaio:'mensagem-vazia',assercoes,resultado:'aprovado'}));
}finally{await pool.end();}
