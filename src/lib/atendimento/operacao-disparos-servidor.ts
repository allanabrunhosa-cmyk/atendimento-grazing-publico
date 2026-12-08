import 'server-only';
import type {IncomingMessage,ServerResponse} from 'node:http';
import type {PoolClient} from 'pg';
import type {RepositorioOperacaoPg} from './operacao-repositorio-pg';
import {objetoOperacao,validarIdOperacao,validarVersaoOperacao,type IdentidadeOperacao} from './operacao-tipos';
import {normalizarTelefoneWoo} from './operacao-woocommerce-automacoes';
import {configuracaoChamadosTx,telefoneCanonicoSql} from './operacao-chamado-humano';
import {
 AMOSTRA_FORA_DISPARO,RITMOS_DISPARO,chaveTelefoneDisparo,formatarTelefoneDisparo,regrasGuardadasDisparo,validarListaDisparo,validarRegrasDisparo,
 type AcaoCampanhaDisparo,type BotaoModeloDisparo,type CampanhaDisparo,type ComoSaiuDisparo,type ConferenciaListaDisparo,type ContatoListaDisparo,
 type DescadastroDisparo,type FeedDisparos,type ForaListaDisparo,type ListaDisparo,type ModeloDisparo,type MotivoExclusaoDisparo,type NumerosDisparo,
 type PainelDisparos,type QuantidadeMotivoDisparo,type RegrasDisparo,type SituacaoCampanhaDisparo,
} from './operacao-disparos';

/** Central de Disparos no servidor: confere a lista contra a base, guarda campanhas
 * como rascunho e as regras. Nada aqui envia mensagem: teste e disparo são recusados
 * com DISPARO_*_DESLIGADO até a etapa do envio existir. */
type Objeto=Record<string,unknown>;
const prefixo='/api/atendimento/operacao';
export const CHAVE_REGRAS_DISPARO='disparos_regras';
const VAZIO:NumerosDisparo={publico:0,enviados:0,entregues:0,lidos:0,responderam:0,descadastros:0,falharam:0,pedidos:0,receita:'0.00'};
/** Status do pedido no site que contam como "em andamento": pago e ainda não entregue. */
export const STATUS_PEDIDO_ANDAMENTO_DISPARO=['processing','completed','em-producao','pedido-pronto'];
/** Pedido pago sem data de entrega conta como em andamento por esse tempo. */
const DIAS_PEDIDO_SEM_ENTREGA=14;
/** Conversa com humano conta enquanto teve mensagem nesse tempo; chamado aberto conta sempre. */
const HORAS_CONVERSA_HUMANO=72;
const LIMITE_CAMPANHAS=100,LIMITE_DESCADASTROS=100,LIMITE_MODELOS=60;
/** Ordem em que o motivo é atribuído: o contato sai pelo primeiro que se aplica. */
const ORDEM:MotivoExclusaoDisparo[]=['telefone_invalido','repetido','descadastrado','equipe_interna','atendimento_humano','pedido_andamento','orcamento_aberto','recebeu_recente'];
const canonico=telefoneCanonicoSql;

function campos(p:unknown,permitidos:string[]):Objeto{if(!objetoOperacao(p)||Object.keys(p).some(k=>!permitidos.includes(k)))throw Error('OPERACAO_ENTRADA_INVALIDA');return p;}
const iso=(v:unknown)=>v instanceof Date?v.toISOString():typeof v==='string'?new Date(v).toISOString():null;
const textoCurto=(v:unknown,max:number)=>typeof v==='string'?v.slice(0,max):'';

/** Template aprovado como o painel mostra. Aceita imagem no cabeçalho e botão de link,
 * que o envio de notificações não usa. "Parar promoções" é o botão de saída da Meta. */
export function modeloDisparo(m:{id:string;nome:string;categoria:string|null;componentes:unknown}):ModeloDisparo|null{
 if(!Array.isArray(m.componentes))return null;
 const partes=m.componentes.filter(objetoOperacao),corpo=partes.find(c=>c.type==='BODY'),cabecalho=partes.find(c=>c.type==='HEADER');
 if(!corpo||typeof corpo.text!=='string'||!corpo.text.trim())return null;
 const botoes:BotaoModeloDisparo[]=[];
 for(const b of (Array.isArray(partes.find(c=>c.type==='BUTTONS')?.buttons)?partes.find(c=>c.type==='BUTTONS')!.buttons as unknown[]:[]).filter(objetoOperacao)){
  const texto=textoCurto(b.text,25);if(!texto)continue;
  if(b.type==='URL')botoes.push({tipo:'url',texto});
  else if(b.type==='QUICK_REPLY')botoes.push({tipo:/^(parar|stop)\b/i.test(texto.trim())?'parar':'resposta',texto});
 }
 const variaveis=new Set([...corpo.text.matchAll(/\{\{\s*(\d+)\s*\}\}/g)].map(x=>x[1])).size;
 const cabecalhoComVariavel=!!cabecalho&&typeof cabecalho.text==='string'&&/\{\{/.test(cabecalho.text);
 return {id:m.id,nome:m.nome.slice(0,512),categoria:(m.categoria??'').toUpperCase().slice(0,40),imagem:cabecalho?.format==='IMAGE',corpo:corpo.text.slice(0,1024),botoes:botoes.slice(0,10),variaveis:cabecalhoComVariavel?variaveis+1:variaveis};
}

/** Chaves (telefone sem o nono dígito) que saem por cada regra, na ordem de ORDEM. */
export async function foraDaListaTx(tx:PoolClient,chaves:string[],r:RegrasDisparo){
 const fora=new Map<string,MotivoExclusaoDisparo>(),naLista=new Set(chaves);
 const marcar=(motivo:MotivoExclusaoDisparo,lista:Iterable<string|null|undefined>)=>{for(const k of lista)if(k&&naLista.has(k)&&!fora.has(k))fora.set(k,motivo);};
 const linhas=async(sql:string,valores:unknown[])=>(await tx.query<{chave:string}>(sql,valores)).rows.map(x=>x.chave);
 if(!chaves.length)return fora;
 marcar('descadastrado',await linhas('SELECT chave FROM atendimento_operacao.disparo_descadastro WHERE chave=ANY($1::text[])',[chaves]));
 if(r.excluirEquipeInterna){const {configuracao}=await configuracaoChamadosTx(tx);marcar('equipe_interna',[...r.numerosEquipe,...Object.values(configuracao.telefones)].filter(Boolean).map(chaveTelefoneDisparo));}
 if(r.excluirAtendimentoHumano)marcar('atendimento_humano',await linhas(`SELECT DISTINCT ${canonico('ct.telefone')} chave FROM atendimento_operacao.conversa v JOIN atendimento_operacao.contato ct ON ct.id=v.contato_id
  WHERE NOT v.ficticia AND (v.estado='humano' AND v.ultima_mensagem_em>now()-make_interval(hours=>$2) OR EXISTS(SELECT 1 FROM atendimento_operacao.chamado_humano h WHERE h.conversa_id=v.id AND h.estado IN ('aberto','assumido')))
  AND ${canonico('ct.telefone')}=ANY($1::text[])`,[chaves,HORAS_CONVERSA_HUMANO]));
 // Card do Pipeline: telefone do pedido e do contato ligado. Pago sem data de entrega vale por alguns dias.
 const negocios=(etapas:string[],andamento:boolean)=>linhas(`SELECT DISTINCT ${canonico('x.t')} chave FROM atendimento_operacao.negocio n JOIN atendimento_operacao.etapa e ON e.id=n.etapa_id
  LEFT JOIN atendimento_operacao.contato ct ON ct.id=n.contato_id LEFT JOIN atendimento_operacao.conversa v ON v.id=n.conversa_id
  CROSS JOIN LATERAL unnest(ARRAY[n.cliente->>'telefone',ct.telefone]) x(t)
  WHERE e.chave=ANY($2::text[]) AND v.ficticia IS NOT TRUE AND x.t IS NOT NULL
  AND (NOT $3::boolean OR n.entrega_em>=(now() AT TIME ZONE 'America/Sao_Paulo')::date-1 OR n.entrega_em IS NULL AND n.etapa_desde>now()-make_interval(days=>$4))
  AND ${canonico('x.t')}=ANY($1::text[])`,[chaves,etapas,andamento,DIAS_PEDIDO_SEM_ENTREGA]);
 if(r.excluirPedidoAndamento){
  marcar('pedido_andamento',await negocios(['pago','impresso'],true));
  // Pedido do site que ainda não virou card (quadro desligado ou webhook antes do quadro).
  const pedidos=(await tx.query<{telefone:unknown;celular:unknown;pais:unknown}>(`SELECT w.conteudo->'billing'->>'phone' telefone,w.conteudo->'billing'->>'cellphone' celular,w.conteudo->'billing'->>'country' pais FROM atendimento_operacao.woo_pedido w
   WHERE w.status=ANY($1::text[]) AND w.atualizado_em>now()-make_interval(days=>$2) AND NOT EXISTS(SELECT 1 FROM atendimento_operacao.negocio n WHERE n.pedido_externo_id=w.external_id) ORDER BY w.atualizado_em DESC LIMIT 5000`,[STATUS_PEDIDO_ANDAMENTO_DISPARO,DIAS_PEDIDO_SEM_ENTREGA])).rows;
  marcar('pedido_andamento',pedidos.flatMap(p=>[normalizarTelefoneWoo(p.telefone,p.pais??'BR'),normalizarTelefoneWoo(p.celular,p.pais??'BR')]).filter((t):t is string=>!!t).map(chaveTelefoneDisparo));
 }
 if(r.excluirOrcamentoAberto)marcar('orcamento_aberto',await negocios(['orcamento'],false));
 marcar('recebeu_recente',await linhas('SELECT chave FROM atendimento_operacao.disparo_contato WHERE chave=ANY($1::text[]) AND enviado_em>now()-make_interval(days=>$2) GROUP BY chave HAVING count(*)>=$3',[chaves,r.intervaloDias,r.maxPorCliente]));
 return fora;
}

/** Conferência da lista: quantos saem por motivo, quem recebe e uma amostra de quem fica de fora. */
export async function conferirListaTx(tx:PoolClient,l:ListaDisparo,r:RegrasDisparo):Promise<{conferencia:ConferenciaListaDisparo;recebem:ContatoListaDisparo[]}>{
 const fora=await foraDaListaTx(tx,[...new Set(l.contatos.map(c=>chaveTelefoneDisparo(c.telefone)))],r);
 const quantos=new Map<MotivoExclusaoDisparo,number>([['telefone_invalido',l.invalidos],['repetido',l.repetidos]]),amostra:ForaListaDisparo[]=[],recebem:ContatoListaDisparo[]=[];
 for(const c of l.contatos){
  const motivo=fora.get(chaveTelefoneDisparo(c.telefone));
  if(!motivo){recebem.push(c);continue;}
  quantos.set(motivo,(quantos.get(motivo)??0)+1);
  if(amostra.length<AMOSTRA_FORA_DISPARO)amostra.push({nome:c.nome,telefone:formatarTelefoneDisparo(c.telefone),motivo});
 }
 const exclusoes:QuantidadeMotivoDisparo[]=ORDEM.map(motivo=>({motivo,quantidade:quantos.get(motivo)??0})).filter(x=>x.quantidade>0);
 return {conferencia:{linhas:l.contatos.length+l.invalidos+l.repetidos,exclusoes,recebem:recebem.length,fora:amostra},recebem};
}

async function regrasTx(tx:PoolClient,trava=false){
 const r=(await tx.query<{conteudo:unknown;versao:string}>(`SELECT conteudo,versao FROM atendimento_operacao.configuracao WHERE chave=$1${trava?' FOR UPDATE':''}`,[CHAVE_REGRAS_DISPARO])).rows[0];
 return {regras:regrasGuardadasDisparo(r?.conteudo),versao:Number(r?.versao??0),existe:!!r};
}
const exclusoesGuardadas=(v:unknown):QuantidadeMotivoDisparo[]=>Array.isArray(v)?v.filter(objetoOperacao).filter(x=>ORDEM.includes(x.motivo as MotivoExclusaoDisparo)&&Number.isSafeInteger(x.quantidade)).map(x=>({motivo:x.motivo as MotivoExclusaoDisparo,quantidade:Number(x.quantidade)})):[];

export class ServicoDisparosOperacao{
 constructor(readonly op:{repo:RepositorioOperacaoPg;numero?:()=>string|null}){}

 async painel(i:IdentidadeOperacao):Promise<PainelDisparos>{
  return this.op.repo.transacao(async tx=>{
   await this.op.repo.exigir(tx,i,'configuracao.visualizar');
   const {regras,versao}=await regrasTx(tx);
   const campanhas=(await tx.query(`SELECT c.id,c.nome,c.situacao,c.modelo_nome,c.lista_nome,c.inicio,c.criada_por_nome,c.ritmo,c.quem_responde,c.exclusoes,c.versao,
    (SELECT count(*) FROM atendimento_operacao.disparo_contato d WHERE d.campanha_id=c.id)::int publico FROM atendimento_operacao.disparo_campanha c ORDER BY c.criada_em DESC,c.id LIMIT $1`,[LIMITE_CAMPANHAS])).rows.map((c):CampanhaDisparo=>({
    id:c.id,nome:c.nome,situacao:c.situacao as SituacaoCampanhaDisparo,modeloNome:c.modelo_nome,lista:c.lista_nome,inicio:iso(c.inicio),criadaPor:c.criada_por_nome,ritmo:Number(c.ritmo),
    quemResponde:c.quem_responde==='comercial'?'comercial':'donatella',numeros:{...VAZIO,publico:Number(c.publico)},exclusoes:exclusoesGuardadas(c.exclusoes),falhas:[],versao:Number(c.versao)}));
   const modelos=(await tx.query<{id:string;nome:string;categoria:string|null;componentes:unknown}>(`SELECT id,nome,categoria,componentes FROM atendimento_operacao.modelo WHERE estado='APPROVED' AND upper(categoria)='MARKETING' ORDER BY nome,id LIMIT $1`,[LIMITE_MODELOS])).rows
    .map(modeloDisparo).filter((m):m is ModeloDisparo=>!!m);
   const total=Number((await tx.query<{n:string}>('SELECT count(*) n FROM atendimento_operacao.disparo_descadastro')).rows[0].n);
   const registros=(await tx.query(`SELECT d.id,d.nome,d.telefone,d.como,d.detalhe,d.em,c.nome campanha FROM atendimento_operacao.disparo_descadastro d LEFT JOIN atendimento_operacao.disparo_campanha c ON c.id=d.campanha_id ORDER BY d.em DESC,d.id LIMIT $1`,[LIMITE_DESCADASTROS])).rows
    .map((d):DescadastroDisparo=>({id:d.id,nome:d.nome,telefone:formatarTelefoneDisparo(d.telefone),como:d.como as ComoSaiuDisparo,detalhe:d.detalhe,campanha:d.campanha??null,em:iso(d.em)!}));
   const usadosHoje=Number((await tx.query<{n:string}>("SELECT count(*) n FROM atendimento_operacao.disparo_contato WHERE enviado_em>=date_trunc('day',now() AT TIME ZONE 'America/Sao_Paulo') AT TIME ZONE 'America/Sao_Paulo'")).rows[0].n);
   return {envio:false,numero:{nome:'Donatella',telefone:textoCurto(this.op.numero?.(),40),qualidade:'desconhecida',limiteDia:null,usadosHoje},campanhas,modelos,regras,versaoRegras:versao,descadastros:{total,registros}};
  });
 }

 /** Sem envio ainda não há registros; o filtro é conferido para a tela não mandar lixo. */
 feed(u:URL):FeedDisparos{
  const periodo=u.searchParams.get('periodo')??'hoje',filtro=u.searchParams.get('filtro')??'todos',situacao=u.searchParams.get('situacao')??'',campanhaId=u.searchParams.get('campanhaId')??'',pagina=Number(u.searchParams.get('pagina')??0);
  if(!['hoje','7d','30d'].includes(periodo)||!['todos','responderam','descadastros','pedidos'].includes(filtro)||situacao&&!['na_fila','enviado','entregue','lido','falhou'].includes(situacao)||campanhaId&&campanhaId.length>64||!Number.isSafeInteger(pagina)||pagina<0||pagina>1000||(u.searchParams.get('busca')??'').length>120)throw Error('DISPARO_FEED_INVALIDO');
  return {numeros:VAZIO,registros:[],mais:false,pagina};
 }

 async conferir(i:IdentidadeOperacao,entrada:unknown):Promise<ConferenciaListaDisparo>{
  const lista=validarListaDisparo(campos(entrada,['lista']).lista);
  return this.op.repo.transacao(async tx=>{
   await this.op.repo.exigir(tx,i,'configurar');
   return (await conferirListaTx(tx,lista,(await regrasTx(tx)).regras)).conferencia;
  });
 }

 /** Guarda a campanha como rascunho, com quem recebe na ordem da lista. Enviar é recusado. */
 async salvarCampanha(i:IdentidadeOperacao,entrada:unknown){
  const p=campos(entrada,['id','nome','lista','modeloId','variavel','quemResponde','inicio','ritmo','enviar','confirmacao','idempotencia']);
  validarIdOperacao(p.id);validarIdOperacao(p.idempotencia);
  if(typeof p.nome!=='string'||!p.nome.trim()||p.nome.length>120||/[\x00-\x1f]/.test(p.nome))throw Error('DISPARO_NOME_INVALIDO');
  if(typeof p.modeloId!=='string'||!p.modeloId||p.modeloId.length>180)throw Error('DISPARO_MODELO_INVALIDO');
  if(p.variavel!=='primeiro_nome'&&p.variavel!=='texto_fixo'||p.quemResponde!=='donatella'&&p.quemResponde!=='comercial'||typeof p.enviar!=='boolean'||!Number.isSafeInteger(p.confirmacao))throw Error('DISPARO_ENTRADA_INVALIDA');
  if(!RITMOS_DISPARO.includes(p.ritmo as number))throw Error('DISPARO_RITMO_INVALIDO');
  const inicio=p.inicio===null?null:typeof p.inicio==='string'&&p.inicio.length<=40&&Number.isFinite(Date.parse(p.inicio))?new Date(p.inicio):null;
  if(p.inicio!==null&&!inicio)throw Error('DISPARO_INICIO_INVALIDO');
  const lista=validarListaDisparo(p.lista);
  if(p.enviar)throw Error('DISPARO_ENVIO_DESLIGADO');
  const {id,nome,modeloId,variavel,quemResponde,ritmo,idempotencia}=p as {id:string;nome:string;modeloId:string;variavel:string;quemResponde:string;ritmo:number;idempotencia:string};
  return this.op.repo.transacao(async tx=>{
   await this.op.repo.exigir(tx,i,'configurar');
   return this.op.repo.comando(tx,i,idempotencia,p,async()=>{
    const m=(await tx.query<{id:string;nome:string;categoria:string|null;componentes:unknown}>("SELECT id,nome,categoria,componentes FROM atendimento_operacao.modelo WHERE id=$1 AND estado='APPROVED' AND upper(categoria)='MARKETING'",[modeloId])).rows[0];
    const modelo=m&&modeloDisparo(m);if(!modelo||modelo.variaveis>1)throw Error('DISPARO_MODELO_INVALIDO');
    if((await tx.query('SELECT 1 FROM atendimento_operacao.disparo_campanha WHERE id=$1',[id])).rowCount)throw Error('DISPARO_CAMPANHA_CONFLITO');
    const {conferencia,recebem}=await conferirListaTx(tx,lista,(await regrasTx(tx)).regras);
    if(!recebem.length)throw Error('DISPARO_SEM_CONTATOS_INVALIDO');
    await tx.query(`INSERT INTO atendimento_operacao.disparo_campanha(id,nome,modelo_id,modelo_nome,variavel,quem_responde,inicio,ritmo,lista_nome,linhas,exclusoes,criada_por,criada_por_nome)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12,$13)`,[id,nome.trim(),modelo.id,modelo.nome,variavel,quemResponde,inicio,ritmo,lista.nome,conferencia.linhas,JSON.stringify(conferencia.exclusoes),i.id,(i.nome||i.id).slice(0,200)]);
    await tx.query('INSERT INTO atendimento_operacao.disparo_contato(campanha_id,chave,posicao,telefone,nome) SELECT $1,x.k,x.p,x.t,x.n FROM unnest($2::text[],$3::int[],$4::text[],$5::text[]) x(k,p,t,n)',
     [id,recebem.map(c=>chaveTelefoneDisparo(c.telefone)),recebem.map((_,k)=>k),recebem.map(c=>c.telefone),recebem.map(c=>c.nome)]);
    await this.op.repo.auditar(tx,i,id,'disparos_campanha_criar',1);
    return {id,versao:1,situacao:'rascunho' as SituacaoCampanhaDisparo};
   },()=>this.op.repo.exigir(tx,i,'configurar'));
  });
 }

 /** Cancelar vale para rascunho e campanha parada. Retomar enviaria: fica recusado. */
 async agir(i:IdentidadeOperacao,entrada:unknown){
  const p=campos(entrada,['id','acao','versao','idempotencia']);validarIdOperacao(p.id);validarIdOperacao(p.idempotencia);validarVersaoOperacao(p.versao);
  if(!['pausar','retomar','cancelar'].includes(p.acao as string))throw Error('DISPARO_ACAO_INVALIDA');
  if(p.acao==='retomar')throw Error('DISPARO_ENVIO_DESLIGADO');
  const {id,acao,versao,idempotencia}=p as {id:string;acao:AcaoCampanhaDisparo;versao:number;idempotencia:string};
  return this.op.repo.transacao(async tx=>{
   await this.op.repo.exigir(tx,i,'configurar');
   return this.op.repo.comando(tx,i,idempotencia,p,async()=>{
    const c=(await tx.query<{situacao:SituacaoCampanhaDisparo;versao:string}>('SELECT situacao,versao FROM atendimento_operacao.disparo_campanha WHERE id=$1 FOR UPDATE',[id])).rows[0];
    if(!c)throw Error('DISPARO_CAMPANHA_AUSENTE');if(Number(c.versao)!==versao)throw Error('DISPARO_CAMPANHA_CONFLITO');
    const proxima:SituacaoCampanhaDisparo=acao==='pausar'&&c.situacao==='enviando'?'pausada':acao==='cancelar'&&['rascunho','agendada','enviando','pausada'].includes(c.situacao)?'cancelada':(()=>{throw Error('DISPARO_ACAO_INVALIDA');})();
    const nova=Number((await tx.query<{versao:string}>('UPDATE atendimento_operacao.disparo_campanha SET situacao=$2,versao=versao+1,atualizada_em=now() WHERE id=$1 RETURNING versao',[id,proxima])).rows[0].versao);
    await this.op.repo.auditar(tx,i,id,'disparos_campanha_'+acao,nova);
    return {id,versao:nova,situacao:proxima};
   },()=>this.op.repo.exigir(tx,i,'configurar'));
  });
 }

 async salvarRegras(i:IdentidadeOperacao,entrada:unknown){
  const p=campos(entrada,['regras','versao','idempotencia']);validarVersaoOperacao(p.versao);validarIdOperacao(p.idempotencia);
  const regras=validarRegrasDisparo(p.regras),versao=p.versao as number;
  return this.op.repo.transacao(async tx=>{
   await this.op.repo.exigir(tx,i,'configurar');
   return this.op.repo.comando(tx,i,p.idempotencia as string,p,async()=>{
    const atual=await regrasTx(tx,true);if(atual.versao!==versao)throw Error('DISPARO_REGRAS_CONFLITO');
    const r=atual.existe
     ?await tx.query<{versao:string}>('UPDATE atendimento_operacao.configuracao SET conteudo=$2::jsonb,versao=versao+1,atualizada_em=now() WHERE chave=$1 RETURNING versao',[CHAVE_REGRAS_DISPARO,JSON.stringify(regras)])
     :await tx.query<{versao:string}>('INSERT INTO atendimento_operacao.configuracao(chave,conteudo,versao) VALUES($1,$2::jsonb,1) ON CONFLICT DO NOTHING RETURNING versao',[CHAVE_REGRAS_DISPARO,JSON.stringify(regras)]);
    if(r.rowCount!==1)throw Error('DISPARO_REGRAS_CONFLITO');
    const nova=Number(r.rows[0].versao);
    await this.op.repo.auditar(tx,i,CHAVE_REGRAS_DISPARO,'configurar_disparos_regras',nova);
    return {versao:nova};
   },()=>this.op.repo.exigir(tx,i,'configurar'));
  });
 }

 async testar(i:IdentidadeOperacao,entrada:unknown):Promise<never>{
  campos(entrada,['modeloId','variavel','idempotencia']);
  await this.op.repo.transacao(tx=>this.op.repo.exigir(tx,i,'configurar'));
  throw Error('DISPARO_TESTE_DESLIGADO');
 }
}

function enviar(res:ServerResponse,valor:unknown,head=false){res.writeHead(200,{'Content-Type':'application/json; charset=utf-8'});res.end(head?undefined:JSON.stringify(valor));}
/** Rotas que recebem a lista inteira: o servidor aceita corpo maior nelas. */
export const ROTAS_LISTA_DISPARO=new Set(['/disparos/lista','/disparos/campanhas']);
/** Chamada depois de sessão HUB, origem e CSRF do handler operacional. */
export function criarExtensaoDisparos(s:ServicoDisparosOperacao){
 return async(req:IncomingMessage,res:ServerResponse,i:IdentidadeOperacao,p?:Record<string,unknown>)=>{
  const u=new URL(req.url??'/','https://atendimento.grazinghub.com.br'),path=u.pathname.slice(prefixo.length),metodo=req.method??'GET';
  if(!path.startsWith('/disparos'))return false;
  if(path==='/disparos'&&['GET','HEAD'].includes(metodo)){enviar(res,await s.painel(i),metodo==='HEAD');return true;}
  if(path==='/disparos/feed'&&['GET','HEAD'].includes(metodo)){await s.op.repo.transacao(tx=>s.op.repo.exigir(tx,i,'configuracao.visualizar'));enviar(res,s.feed(u),metodo==='HEAD');return true;}
  if(metodo!=='POST')return false;
  if(path==='/disparos/lista'){enviar(res,await s.conferir(i,p));return true;}
  if(path==='/disparos/campanhas'){enviar(res,await s.salvarCampanha(i,p));return true;}
  if(path==='/disparos/campanha/acao'){enviar(res,await s.agir(i,p));return true;}
  if(path==='/disparos/regras'){enviar(res,await s.salvarRegras(i,p));return true;}
  if(path==='/disparos/teste'){await s.testar(i,p);return true;}
  return false;
 };
}
