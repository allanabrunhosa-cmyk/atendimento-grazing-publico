import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {Pool} from 'pg';
import {AUTOR_DISPAROS_OPERACAO,RepositorioOperacaoPg} from '../../src/lib/atendimento/operacao-repositorio-pg';
import type {IdentidadeOperacao} from '../../src/lib/atendimento/operacao-tipos';

// Prova, no banco fictício, de que a conversa aberta pelo disparo só entra na lista do Chat
// quando o cliente responde ou alguém escreve nela. Nada é enviado: as mensagens são gravadas
// direto no banco, com telefones fictícios.
const url=new URL(process.env.OPERACAO_BANCO_TESTE??'');
if(url.protocol!=='postgresql:'||url.pathname!=='/donatella_ensaio_operacao'||!['127.0.0.1','localhost'].includes(url.hostname))throw Error('ENSAIO_ISOLADO_EXIGIDO');
const pool=new Pool({connectionString:url.href,max:4});
globalThis.fetch=async()=>{throw Error('ENVIO_EXTERNO_PROIBIDO');};
const bia:IdentidadeOperacao={id:'fixture-chat-bia',nome:'Bia Fictícia',perfilId:'fixture',sessaoVersao:1,permissoes:[],tipo:'usuario'};
const repo=new RepositorioOperacaoPg(pool,async()=>true,()=>'operacao','/tmp/disparos-ficticios',undefined,undefined,'humano',{numeroId:'1234567',wabaId:'7654321',ficticio:false});
let assercoes=0,telefones=0,minutos=0;
const igual=(a:unknown,b:unknown)=>{assert.deepEqual(a,b);assercoes++;};
const q=(sql:string,v:unknown[]=[])=>pool.query(sql,v);
const PREFIXO='Prova Chat ',inicio=Date.now()-6*3600_000;

async function contato(nome:string){const id=randomUUID(),tel='55119620'+String(++telefones).padStart(4,'0');await q('INSERT INTO atendimento_operacao.contato(id,nome,telefone,identidade_canal) VALUES($1,$2,$3,$4)',[id,PREFIXO+nome,tel,`whatsapp:1234567:${tel}`]);return id;}
async function conversa(contatoId:string,estado='ia'){const id=randomUUID();await q('INSERT INTO atendimento_operacao.conversa(id,contato_id,estado,ficticia) VALUES($1,$2,$3,false)',[id,contatoId,estado]);return id;}
async function mensagem(conversaId:string,autor:'cliente'|'humano'|'ia'|'automacao',autorId:string|null,tipo='text',metadados:Record<string,unknown>={},conteudo='Oi'){
 const em=new Date(inicio+(++minutos)*60_000).toISOString();
 await q('INSERT INTO atendimento_operacao.mensagem(id,conversa_id,autor,autor_id,conteudo,tipo,estado,metadados,criada_em) VALUES($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9)',[randomUUID(),conversaId,autor,autorId,conteudo,tipo,autor==='cliente'?'recebido':'entregue',JSON.stringify(metadados),em]);
 await q(`UPDATE atendimento_operacao.conversa SET ultima_mensagem_em=$2${autor==='cliente'?',ultima_cliente_em=$2':''} WHERE id=$1`,[conversaId,em]);
}
const disparo=(c:string)=>mensagem(c,'automacao',AUTOR_DISPAROS_OPERACAO,'template',{},'Oi Ana! O Natal está chegando.');
const reacao={tipoOriginal:'reaction',projecaoRecebida:{versao:1,formato:'reaction',estado:'emoji',emoji:'❤️'}};
const lista=async(p:{busca?:string;estado?:string}={})=>{const r=await repo.listar(bia,p);return {...r,nossos:r.registros.filter(v=>String(v.nome).toLowerCase().startsWith(PREFIXO.toLowerCase())).map(v=>({nome:String(v.nome).slice(PREFIXO.length).toLowerCase(),id:String(v.id)}))};};
const nomes=async(p:{busca?:string;estado?:string}={})=>(await lista(p)).nossos.map(v=>v.nome).sort();

try{
 if((await q('SELECT count(*)::int n FROM atendimento_operacao.conversa')).rows[0].n!==0)throw Error('BANCO_DE_ENSAIO_RECRIADO_EXIGIDO');
 // Só o disparo: fica fora.
 const soDisparo=await conversa(await contato('Só disparo'));await disparo(soDisparo);
 // O cliente respondeu: entra.
 const respondeu=await conversa(await contato('Respondeu'));await disparo(respondeu);await mensagem(respondeu,'cliente',null,'text',{},'Quero o cardápio de Natal');
 // Só reagiu com um emoji: continua fora.
 const reagiu=await conversa(await contato('Reagiu'));await disparo(reagiu);await mensagem(reagiu,'cliente',null,'unsupported',reacao,'');
 // A equipe escreveu depois do disparo: entra.
 const equipe=await conversa(await contato('Equipe escreveu'));await disparo(equipe);await mensagem(equipe,'humano','fixture-chat-bia','text',{autorNome:'Bia'},'Oi! Posso ajudar?');
 // Aberta pelo aviso de pedido do site, depois recebeu o disparo: não foi o disparo que abriu, entra.
 const pedido=await conversa(await contato('Pedido do site'));await mensagem(pedido,'automacao','service:donatella-woocommerce','template',{},'Recebemos seu pedido');await disparo(pedido);
 // Conversa sem mensagem continua como antes.
 await conversa(await contato('Sem mensagem'));
 // Cliente antigo: a conversa encerrada com histórico representa o contato; a nova, só do disparo, não.
 const antigoContato=await contato('Antigo'),antiga=await conversa(antigoContato);
 await mensagem(antiga,'cliente',null,'text',{},'Vocês entregam em Moema?');await mensagem(antiga,'humano','fixture-chat-bia','text',{},'Entregamos sim!');
 await q("UPDATE atendimento_operacao.conversa SET estado='encerrada' WHERE id=$1",[antiga]);
 const nova=await conversa(antigoContato);await disparo(nova);

 // Lista do Chat sem busca: só quem respondeu ou recebeu mensagem de alguém.
 const padrao=await lista();
 igual(padrao.nossos.map(v=>v.nome).sort(),['equipe escreveu','pedido do site','respondeu','sem mensagem']);
 igual(padrao.contagens?.total,4);
 igual(padrao.contagens?.conversasPendentes,1);
 // Encerradas: o cliente antigo aparece pela conversa antiga.
 igual((await lista({estado:'encerrada'})).nossos,[{nome:'antigo',id:antiga}]);
 // A busca acha quem só recebeu o disparo.
 igual(await nomes({busca:'só disparo'}),['só disparo']);
 igual((await lista({busca:'antigo'})).nossos,[{nome:'antigo',id:nova}]);
 igual(await nomes({busca:'Prova Chat'}),['antigo','equipe escreveu','pedido do site','reagiu','respondeu','sem mensagem','só disparo']);

 // Quando o cliente responde, a conversa entra no Chat e sobe para o topo.
 await mensagem(soDisparo,'cliente',null,'text',{},'Tem panetone?');
 const depois=await lista();
 igual(depois.nossos.map(v=>v.nome).sort(),['equipe escreveu','pedido do site','respondeu','sem mensagem','só disparo']);
 igual(depois.nossos[0],{nome:'só disparo',id:soDisparo});
 // O cliente antigo que responde volta pela conversa nova.
 await mensagem(nova,'cliente',null,'text',{},'Quero encomendar');
 igual((await lista()).nossos.find(v=>v.nome==='antigo'),{nome:'antigo',id:nova});
 // Abrir pelo id (feed de Disparos) continua funcionando para quem só reagiu.
 igual((await repo.historico(bia,{conversaId:reagiu})).conversa.id,reagiu);
 console.log(JSON.stringify({prova:'disparos-chat-banco',assercoes}));
}finally{await pool.end();}
