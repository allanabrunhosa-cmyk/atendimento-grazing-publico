import 'server-only';
import {createHash} from 'node:crypto';
import type {IncomingMessage,ServerResponse} from 'node:http';
import type {Pool,PoolClient} from 'pg';
import type {RepositorioOperacaoPg} from './operacao-repositorio-pg';
import {objetoOperacao,validarIdOperacao,validarVersaoOperacao,type IdentidadeOperacao} from './operacao-tipos';
import type {ProdutoSite} from './site-grazing';
import {AMOSTRA_FORA_DISPARO,campanhaEditavelDisparo,type SituacaoCampanhaDisparo} from './operacao-disparos';
import {guardarRegrasTx} from './operacao-disparos-servidor';
import {NA_COTA_EMAIL,type EnvioEmailResend} from './operacao-disparos-email-envio';
import {
 HORAS_TESTE_EMAIL,LIMITE_IMAGEM_EMAIL,assinaturaConteudoEmail,emailDisparo,MOTIVOS_EXCLUSAO_EMAIL,linkEmail,validarConteudoEmail,validarListaEmail,validarRegrasEmail,
 type CampanhaEmail,type ComoSaiuEmail,type ConferenciaEmail,type ConteudoEmail,type ContatoEmail,type CotaEmail,type DescadastroEmail,type DiasEnvioEmail,type EnvioEmail,type FeedEmail,type FiltroFeedEmail,
 type ListaEmail,type MotivoExclusaoEmail,type NumerosEmail,type PainelEmail,type ProdutoEmail,type QuantidadeMotivoEmail,type RegrasEmail,type RemetenteEmail,type SituacaoEnvioEmail,
} from './operacao-disparos-email';

/** Canal E-mail no servidor: confere a lista, guarda campanhas, regras e fotos. Quem envia é
 * o EnvioEmailResend; sem ele, agendar, enviar e testar são recusados com DISPARO_*_DESLIGADO. */
type Objeto=Record<string,unknown>;
const prefixo='/api/atendimento/operacao';
export const CHAVE_REGRAS_EMAIL='disparos_email_regras';
/** respostasPara vazio obriga a escolher o endereço antes de salvar as regras. */
export const REGRAS_EMAIL_PADRAO:RegrasEmail={respostasPara:'',emailsEquipe:[],intervaloDias:14,pausarFalhasPct:5,janelaPedidoDias:7};
/** Contatos guardados no plano gratuito da Resend. Passou disso, ela recusa a campanha inteira. */
export const LIMITE_CONTATOS_EMAIL=1000;
const LIMITE_CAMPANHAS=100,LIMITE_DESCADASTROS=100,LIMITE_FEED=100,LIMITE_PRODUTOS_PAINEL=200;
/** O painel não espera um site lento: sem resposta nesse tempo, abre sem produtos. */
const ESPERA_SITE_MS=6000;
const ORDEM=Object.keys(MOTIVOS_EXCLUSAO_EMAIL) as MotivoExclusaoEmail[];
const MOTIVO_POR_SAIDA:Record<ComoSaiuEmail,MotivoExclusaoEmail>={link:'descadastrado',equipe:'descadastrado',voltou:'voltou',denuncia:'denunciou'};
export const CAMINHO_IMAGEM_EMAIL='/operacao/email/imagem/';

function campos(p:unknown,permitidos:string[]):Objeto{if(!objetoOperacao(p)||Object.keys(p).some(k=>!permitidos.includes(k)))throw Error('OPERACAO_ENTRADA_INVALIDA');return p;}
const iso=(v:unknown)=>v instanceof Date?v.toISOString():null;

/** Foto em data: URL, já reduzida no navegador. O tipo vem dos bytes, não do que foi declarado. */
export function lerImagemEmail(v:unknown){
 const m=typeof v==='string'&&v.length<=LIMITE_IMAGEM_EMAIL*1.4?/^data:image\/(?:jpeg|png);base64,([A-Za-z0-9+/]+={0,2})$/.exec(v):null;
 if(!m)throw Error('DISPARO_EMAIL_IMAGEM_INVALIDA');
 const bytes=Buffer.from(m[1],'base64');
 const mime=bytes.subarray(0,3).equals(Buffer.from([0xff,0xd8,0xff]))?'image/jpeg':bytes.subarray(0,8).equals(Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]))?'image/png':null;
 if(!mime||bytes.length<100||bytes.length>LIMITE_IMAGEM_EMAIL)throw Error('DISPARO_EMAIL_IMAGEM_INVALIDA');
 return {bytes,mime,resumo:createHash('sha256').update(bytes).digest('hex')};
}
/** Conteúdo para guardar: foto só por link, porque o Gmail não mostra imagem embutida. */
function conteudoGuardado(v:unknown):ConteudoEmail{
 const c=validarConteudoEmail(v);
 if([c.imagem,...c.produtos.map(p=>p.imagem)].some(i=>i!==null&&!linkEmail(i)))throw Error('DISPARO_EMAIL_IMAGEM_INVALIDA');
 return c;
}
/** Produto do site como o e-mail mostra. Faixa de preço vira "a partir de". */
export function produtoEmail(p:ProdutoSite):ProdutoEmail|null{
 const preco=p.preco?.replace(/^de (R\$\s?[\d.,]*\d) a .*$/u,'a partir de $1')??'';
 if(!p.emEstoque||!preco||preco.length>30||!linkEmail(p.url))return null;
 return {id:String(p.id),nome:p.nome.slice(0,120),preco,link:p.url,imagem:p.imagem&&linkEmail(p.imagem)?p.imagem:null};
}

export async function regrasEmailTx(tx:PoolClient){
 const r=(await tx.query<{conteudo:unknown;versao:string}>('SELECT conteudo,versao FROM atendimento_operacao.configuracao WHERE chave=$1',[CHAVE_REGRAS_EMAIL])).rows[0];
 return {regras:r?validarRegrasEmail(r.conteudo):REGRAS_EMAIL_PADRAO,versao:Number(r?.versao??0)};
}

/** Conferência da lista: quem sai e por quê, quem recebe e quantos ainda não ocupam lugar no plano. */
export async function conferirListaEmailTx(tx:PoolClient,l:ListaEmail,r:RegrasEmail):Promise<{conferencia:ConferenciaEmail;recebem:ContatoEmail[]}>{
 const emails=l.contatos.map(c=>c.email),fora=new Map<string,MotivoExclusaoEmail>();
 for(const x of (await tx.query<{email:string}>('SELECT DISTINCT email FROM atendimento_operacao.email_contato WHERE email=ANY($1::text[]) AND enviado_em>now()-make_interval(days=>$2)',[emails,r.intervaloDias])).rows)fora.set(x.email,'recebeu_recente');
 // Quem saiu da lista prevalece sobre quem só recebeu há pouco.
 for(const x of (await tx.query<{email:string;como:ComoSaiuEmail}>('SELECT email,como FROM atendimento_operacao.email_descadastro WHERE email=ANY($1::text[])',[emails])).rows)fora.set(x.email,MOTIVO_POR_SAIDA[x.como]);
 const quantos=new Map<MotivoExclusaoEmail,number>([['email_invalido',l.invalidos],['repetido',l.repetidos]]),amostra:ConferenciaEmail['fora']=[],recebem:ContatoEmail[]=[];
 for(const c of l.contatos){const motivo=fora.get(c.email);if(!motivo){recebem.push(c);continue;}quantos.set(motivo,(quantos.get(motivo)??0)+1);if(amostra.length<AMOSTRA_FORA_DISPARO)amostra.push({...c,motivo});}
 const usados=Number((await tx.query<{n:string}>(`SELECT count(DISTINCT d.email) n FROM atendimento_operacao.email_contato d WHERE d.email=ANY($1::text[]) AND ${NA_COTA_EMAIL}`,[recebem.map(c=>c.email)])).rows[0].n);
 const exclusoes=ORDEM.map(motivo=>({motivo,quantidade:quantos.get(motivo)??0})).filter(x=>x.quantidade>0);
 return {conferencia:{linhas:l.contatos.length+l.invalidos+l.repetidos,exclusoes,recebem:recebem.length,novos:recebem.length-usados,fora:amostra},recebem};
}

/* Contas por situação. Cada situação inclui as anteriores: quem clicou também abriu e recebeu. */
const CONTAS=`count(*)::int publico,count(*) FILTER (WHERE d.situacao='na_fila')::int na_fila,count(*) FILTER (WHERE d.enviado_em IS NOT NULL)::int enviados,
 count(*) FILTER (WHERE d.situacao IN ('entregue','aberto','clicou'))::int entregues,count(*) FILTER (WHERE d.situacao IN ('aberto','clicou'))::int abertos,
 count(*) FILTER (WHERE d.situacao='clicou')::int clicaram,count(*) FILTER (WHERE d.situacao='falhou')::int falharam,
 count(*) FILTER (WHERE s.como IN ('link','equipe'))::int descadastros,count(*) FILTER (WHERE s.como='denuncia')::int denuncias`;
const JUNCAO='atendimento_operacao.email_contato d LEFT JOIN atendimento_operacao.email_descadastro s ON s.email=d.email AND s.campanha_id=d.campanha_id';
/** Pedido pago, do mesmo e-mail, feito depois do envio e dentro da janela. Conta uma vez só,
 * para o último e-mail recebido antes dele. */
const PAGOS="('processing','completed','em-producao','pedido-pronto','retirado-entrega')";
const PEDIDOS=`SELECT DISTINCT ON (w.external_id) w.external_id numero,d.campanha_id,d.email,d.enviado_em,CASE WHEN w.conteudo->>'total' ~ '^[0-9]{1,9}([.][0-9]{1,2})?$' THEN (w.conteudo->>'total')::numeric ELSE 0 END valor
 FROM atendimento_operacao.woo_pedido w CROSS JOIN LATERAL (SELECT CASE WHEN w.conteudo->>'date_created_gmt' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}$' THEN (w.conteudo->>'date_created_gmt')::timestamp AT TIME ZONE 'UTC' END em) p
 JOIN atendimento_operacao.email_contato d ON d.email=lower(w.conteudo->'billing'->>'email') AND d.situacao<>'falhou' AND p.em>=d.enviado_em AND p.em<d.enviado_em+make_interval(days=>$1)
 WHERE w.status IN ${PAGOS} ORDER BY w.external_id,d.enviado_em DESC`;
type PedidoDepois={numero:string;campanha_id:string;email:string;enviado_em:Date;valor:string};
const numeros=(n:Record<string,number>|undefined,pedidos:PedidoDepois[]=[]):NumerosEmail=>({publico:n?.publico??0,enviados:n?.enviados??0,entregues:n?.entregues??0,abertos:n?.abertos??0,clicaram:n?.clicaram??0,descadastros:n?.descadastros??0,denuncias:n?.denuncias??0,falharam:n?.falharam??0,pedidos:pedidos.length,receita:pedidos.reduce((s,p)=>s+Number(p.valor),0).toFixed(2)});
const FILTROS:Record<FiltroFeedEmail,string>={todos:'true',entregues:"d.situacao IN ('entregue','aberto','clicou')",abertos:"d.situacao IN ('aberto','clicou')",clicaram:"d.situacao='clicou'",pedidos:"(d.campanha_id::text||':'||d.email)=ANY($4::text[])",descadastros:'s.email IS NOT NULL',falharam:"d.situacao='falhou'"};
const PERIODOS:Record<string,string>={hoje:"date_trunc('day',now() AT TIME ZONE 'America/Sao_Paulo') AT TIME ZONE 'America/Sao_Paulo'",'7d':"now()-interval '7 days'",'30d':"now()-interval '30 days'"};

export type OpcoesDisparosEmail={repo:RepositorioOperacaoPg;envio?:EnvioEmailResend;origem:string;remetente:RemetenteEmail;produtos?:(signal:AbortSignal)=>Promise<ProdutoSite[]>};
export class ServicoDisparosEmail{
 constructor(readonly op:OpcoesDisparosEmail){}

 private async produtos():Promise<ProdutoEmail[]>{
  if(!this.op.produtos)return [];
  try{return (await this.op.produtos(AbortSignal.timeout(ESPERA_SITE_MS))).map(produtoEmail).filter((p):p is ProdutoEmail=>!!p).slice(0,LIMITE_PRODUTOS_PAINEL);}catch{return [];}
 }

 async painel(i:IdentidadeOperacao):Promise<PainelEmail>{
  const dados=await this.op.repo.transacao(async tx=>{
   await this.op.repo.exigir(tx,i,'configuracao.visualizar');
   const {regras,versao}=await regrasEmailTx(tx);
   const linhas=(await tx.query(`SELECT id,nome,situacao,conteudo,lista_nome,inicio,dias,criada_por_nome,exclusoes,versao,motivo_pausa FROM atendimento_operacao.email_campanha ORDER BY criada_em DESC,id LIMIT $1`,[LIMITE_CAMPANHAS])).rows;
   const ids=linhas.map(c=>c.id as string),contas=new Map<string,Record<string,number>>(),falhas=new Map<string,{codigo:string;quantidade:number}[]>();
   for(const n of (await tx.query(`SELECT d.campanha_id,${CONTAS} FROM ${JUNCAO} WHERE d.campanha_id=ANY($1::uuid[]) GROUP BY 1`,[ids])).rows)contas.set(n.campanha_id,n);
   for(const f of (await tx.query<{campanha_id:string;codigo:string;n:number}>("SELECT campanha_id,coalesce(codigo,'recusado') codigo,count(*)::int n FROM atendimento_operacao.email_contato WHERE campanha_id=ANY($1::uuid[]) AND situacao='falhou' GROUP BY 1,2 ORDER BY 3 DESC",[ids])).rows)
    falhas.set(f.campanha_id,[...falhas.get(f.campanha_id)??[],{codigo:f.codigo,quantidade:f.n}]);
   const pedidos=(await tx.query<PedidoDepois>(PEDIDOS,[regras.janelaPedidoDias])).rows;
   const campanhas=linhas.map((c):CampanhaEmail=>({id:c.id,nome:c.nome,situacao:c.situacao as SituacaoCampanhaDisparo,conteudo:c.conteudo as ConteudoEmail,lista:c.lista_nome,inicio:iso(c.inicio),dias:c.dias as DiasEnvioEmail,criadaPor:c.criada_por_nome,
    numeros:numeros(contas.get(c.id),pedidos.filter(p=>p.campanha_id===c.id)),exclusoes:c.exclusoes as QuantidadeMotivoEmail[],falhas:falhas.get(c.id)??[],versao:Number(c.versao),naFila:contas.get(c.id)?.na_fila??0,motivoPausa:c.motivo_pausa??null}));
   const total=Number((await tx.query<{n:string}>('SELECT count(*) n FROM atendimento_operacao.email_descadastro')).rows[0].n);
   const registros=(await tx.query('SELECT d.id,d.nome,d.email,d.como,d.em,c.nome campanha FROM atendimento_operacao.email_descadastro d LEFT JOIN atendimento_operacao.email_campanha c ON c.id=d.campanha_id ORDER BY d.em DESC,d.id LIMIT $1',[LIMITE_DESCADASTROS])).rows
    .map((d):DescadastroEmail=>({id:d.id,nome:d.nome||'Sem nome',email:d.email,como:d.como as ComoSaiuEmail,campanha:d.campanha??null,em:iso(d.em)!}));
   const cota:CotaEmail={limiteContatos:LIMITE_CONTATOS_EMAIL,usados:Number((await tx.query<{n:string}>(`SELECT count(DISTINCT d.email) n FROM atendimento_operacao.email_contato d WHERE ${NA_COTA_EMAIL}`)).rows[0].n)};
   const testes=(await tx.query('SELECT assinatura,email,em FROM atendimento_operacao.email_teste WHERE em>now()-make_interval(hours=>$1) ORDER BY em DESC LIMIT 50',[HORAS_TESTE_EMAIL])).rows.map(t=>({assinatura:t.assinatura as string,email:t.email as string,em:iso(t.em)!}));
   return {envio:this.op.envio?.ligado()??false,remetente:this.op.remetente,cota,campanhas,regras,versaoRegras:versao,descadastros:{total,registros},testes};
  });
  // Fora da transação: a leitura do site não segura uma conexão do banco.
  return {...dados,produtos:await this.produtos()};
 }

 async feed(i:IdentidadeOperacao,u:URL):Promise<FeedEmail>{
  const periodo=u.searchParams.get('periodo')??'hoje',filtro=u.searchParams.get('filtro')??'todos',campanhaId=u.searchParams.get('campanhaId')??'',busca=(u.searchParams.get('busca')??'').trim();
  if(!Object.hasOwn(PERIODOS,periodo)||!Object.hasOwn(FILTROS,filtro)||campanhaId&&!/^[a-f0-9-]{36}$/i.test(campanhaId)||busca.length>120)throw Error('DISPARO_FEED_INVALIDO');
  return this.op.repo.transacao(async tx=>{
   await this.op.repo.exigir(tx,i,'configuracao.visualizar');
   const pedidos=(await tx.query<PedidoDepois>(PEDIDOS,[(await regrasEmailTx(tx)).regras.janelaPedidoDias])).rows,porContato=new Map(pedidos.map(p=>[p.campanha_id+':'+p.email,p]));
   const inicio=new Date((await tx.query<{d:Date}>(`SELECT ${PERIODOS[periodo]} d`)).rows[0].d);
   const base=`d.enviado_em>=${PERIODOS[periodo]} AND ($1::text='' OR d.campanha_id::text=lower($1))`;
   const n=(await tx.query(`SELECT ${CONTAS} FROM ${JUNCAO} WHERE ${base}`,[campanhaId])).rows[0];
   const pedidoDe=(campanha:string,email:string)=>{const p=porContato.get(campanha+':'+email);return p?{numero:p.numero,valor:Number(p.valor).toFixed(2)}:null;};
   const registros=(await tx.query(`SELECT d.campanha_id,c.nome campanha,d.email,d.nome,d.situacao,d.codigo,coalesce(d.situacao_em,d.enviado_em) em,s.email IS NOT NULL saiu FROM ${JUNCAO} JOIN atendimento_operacao.email_campanha c ON c.id=d.campanha_id
    WHERE ${base} AND ${FILTROS[filtro as FiltroFeedEmail]} AND ($2::text='' OR d.nome ILIKE '%'||$2||'%' OR d.email ILIKE '%'||$2||'%') AND ($4::text[] IS NOT NULL) ORDER BY em DESC,d.email LIMIT $3`,[campanhaId,busca.replace(/[\\%_]/g,'\\$&'),LIMITE_FEED,[...porContato.keys()]])).rows
    .map((e):EnvioEmail=>({id:createHash('sha256').update(`${e.campanha_id}:${e.email}`).digest('hex').slice(0,32),campanhaId:e.campanha_id,campanha:e.campanha,nome:e.nome||'Sem nome',email:e.email,situacao:e.situacao as SituacaoEnvioEmail,em:iso(e.em)!,descadastrou:e.saiu,pedido:pedidoDe(e.campanha_id,e.email),falha:e.situacao==='falhou'?e.codigo??'recusado':null}));
   return {numeros:numeros(n,pedidos.filter(p=>p.enviado_em>=inicio&&(!campanhaId||p.campanha_id===campanhaId.toLowerCase()))),registros};
  });
 }

 async conferir(i:IdentidadeOperacao,entrada:unknown):Promise<ConferenciaEmail>{
  const lista=validarListaEmail(campos(entrada,['lista']).lista);
  return this.op.repo.transacao(async tx=>{await this.op.repo.exigir(tx,i,'configurar');return (await conferirListaEmailTx(tx,lista,(await regrasEmailTx(tx)).regras)).conferencia;});
 }

 /** Guarda a foto e devolve o link público dela. A mesma foto devolve o mesmo link. */
 async guardarImagem(i:IdentidadeOperacao,entrada:unknown){
  const f=lerImagemEmail(campos(entrada,['imagem']).imagem);
  await this.op.repo.transacao(async tx=>{
   await this.op.repo.exigir(tx,i,'configurar');
   await tx.query('INSERT INTO atendimento_operacao.email_imagem(resumo,mime,bytes,autor_id) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',[f.resumo,f.mime,f.bytes,i.id]);
  });
  return {url:`${this.op.origem}${CAMINHO_IMAGEM_EMAIL}${f.resumo}.${f.mime==='image/png'?'png':'jpg'}`};
 }

 /** Com versao, edita um rascunho; sem, cria. Com lista null, ficam os contatos já guardados. */
 async salvarCampanha(i:IdentidadeOperacao,entrada:unknown){
  const p=campos(entrada,['id','versao','nome','conteudo','lista','inicio','dias','enviar','confirmacao','idempotencia']);validarIdOperacao(p.id);validarIdOperacao(p.idempotencia);
  if(p.versao!==null)validarVersaoOperacao(p.versao);
  if(typeof p.nome!=='string'||!p.nome.trim()||p.nome.length>120||/[\x00-\x1f]/.test(p.nome))throw Error('DISPARO_NOME_INVALIDO');
  if(p.dias!==1&&p.dias!==2&&p.dias!==3)throw Error('DISPARO_RITMO_INVALIDO');
  if(typeof p.enviar!=='boolean'||!Number.isSafeInteger(p.confirmacao))throw Error('DISPARO_ENTRADA_INVALIDA');
  if(p.inicio!==null&&(typeof p.inicio!=='string'||p.inicio.length>40||!Number.isFinite(Date.parse(p.inicio))))throw Error('DISPARO_INICIO_INVALIDO');
  const conteudo=conteudoGuardado(p.conteudo),lista=p.lista===null?null:validarListaEmail(p.lista),inicio=p.inicio===null?null:new Date(p.inicio as string),id=p.id as string,nome=p.nome.trim();
  if(p.versao===null&&!lista)throw Error('DISPARO_LISTA_INVALIDA');
  if(p.enviar&&!this.op.envio?.ligado())throw Error('DISPARO_ENVIO_DESLIGADO');
  return this.op.repo.transacao(async tx=>{
   await this.op.repo.exigir(tx,i,'configurar');
   return this.op.repo.comando(tx,i,p.idempotencia as string,p,async()=>{
    const atual=(await tx.query<{situacao:SituacaoCampanhaDisparo;versao:string;conteudo:ConteudoEmail}>('SELECT situacao,versao,conteudo FROM atendimento_operacao.email_campanha WHERE id=$1 FOR UPDATE',[id])).rows[0];
    if(p.versao===null){if(atual)throw Error('DISPARO_CAMPANHA_CONFLITO');}
    else{if(!atual)throw Error('DISPARO_CAMPANHA_AUSENTE');if(!campanhaEditavelDisparo(atual.situacao))throw Error('DISPARO_EDICAO_INVALIDA');if(Number(atual.versao)!==p.versao)throw Error('DISPARO_CAMPANHA_CONFLITO');}
    const r=lista&&await conferirListaEmailTx(tx,lista,(await regrasEmailTx(tx)).regras);
    if(r&&!r.recebem.length)throw Error('DISPARO_SEM_CONTATOS_INVALIDO');
    const versao=atual
     ?Number((await tx.query<{versao:string}>(`UPDATE atendimento_operacao.email_campanha SET nome=$2,conteudo=$3::jsonb,inicio=$4,dias=$5,lista_nome=coalesce($6,lista_nome),linhas=coalesce($7,linhas),exclusoes=coalesce($8::jsonb,exclusoes),
       situacao='rascunho',versao=versao+1,atualizada_em=now() WHERE id=$1 RETURNING versao`,[id,nome,JSON.stringify(conteudo),inicio,p.dias,lista?.nome??null,r?.conferencia.linhas??null,r?JSON.stringify(r.conferencia.exclusoes):null])).rows[0].versao)
     :Number((await tx.query<{versao:string}>(`INSERT INTO atendimento_operacao.email_campanha(id,nome,conteudo,inicio,dias,lista_nome,linhas,exclusoes,criada_por,criada_por_nome) VALUES($1,$2,$3::jsonb,$4,$5,$6,$7,$8::jsonb,$9,$10) RETURNING versao`,
       [id,nome,JSON.stringify(conteudo),inicio,p.dias,lista!.nome,r!.conferencia.linhas,JSON.stringify(r!.conferencia.exclusoes),i.id,(i.nome||i.id).slice(0,200)])).rows[0].versao);
    if(r){
     // Rascunho e agendada nunca enviaram; a conferência garante isso antes de trocar a lista.
     if((await tx.query('SELECT 1 FROM atendimento_operacao.email_contato WHERE campanha_id=$1 AND enviado_em IS NOT NULL LIMIT 1',[id])).rowCount)throw Error('DISPARO_EDICAO_INVALIDA');
     await tx.query('DELETE FROM atendimento_operacao.email_contato WHERE campanha_id=$1',[id]);
     await tx.query('INSERT INTO atendimento_operacao.email_contato(campanha_id,email,posicao,nome) SELECT $1,x.e,x.p-1,x.n FROM unnest($2::text[],$3::text[]) WITH ORDINALITY x(e,n,p)',[id,r.recebem.map(c=>c.email),r.recebem.map(c=>c.nome)]);
    }
    await this.op.repo.auditar(tx,i,id,atual?'disparos_email_editar':'disparos_email_criar',versao);
    if(p.enviar)return this.op.envio!.ligarTx(tx,i,{id,conteudo,confirmacao:p.confirmacao as number,inicio,jaTestada:atual?.situacao==='agendada'&&assinaturaConteudoEmail(atual.conteudo)===assinaturaConteudoEmail(conteudo)});
    return {id,versao,situacao:'rascunho' as SituacaoCampanhaDisparo};
   },()=>this.op.repo.exigir(tx,i,'configurar'));
  });
 }

 /** Pausar segura as partes que ainda não saíram. Retomar exige o envio ligado. */
 async agir(i:IdentidadeOperacao,entrada:unknown){
  const p=campos(entrada,['id','acao','versao','idempotencia']);validarIdOperacao(p.id);validarIdOperacao(p.idempotencia);validarVersaoOperacao(p.versao);
  if(!['pausar','retomar','cancelar'].includes(p.acao as string))throw Error('DISPARO_ACAO_INVALIDA');
  return this.op.repo.transacao(async tx=>{
   await this.op.repo.exigir(tx,i,'configurar');
   return this.op.repo.comando(tx,i,p.idempotencia as string,p,async()=>{
    const c=(await tx.query<{situacao:SituacaoCampanhaDisparo;versao:string}>('SELECT situacao,versao FROM atendimento_operacao.email_campanha WHERE id=$1 FOR UPDATE',[p.id])).rows[0];
    if(!c)throw Error('DISPARO_CAMPANHA_AUSENTE');if(Number(c.versao)!==p.versao)throw Error('DISPARO_CAMPANHA_CONFLITO');
    if(p.acao==='retomar'&&!this.op.envio?.ligado())throw Error('DISPARO_ENVIO_DESLIGADO');
    const situacao:SituacaoCampanhaDisparo|null=p.acao==='cancelar'&&!['concluida','cancelada'].includes(c.situacao)?'cancelada':p.acao==='pausar'&&c.situacao==='enviando'?'pausada':p.acao==='retomar'&&c.situacao==='pausada'?'enviando':null;
    if(!situacao)throw Error('DISPARO_ACAO_INVALIDA');
    if(p.acao==='retomar')await this.op.envio!.retomarTx(tx,p.id as string);
    const versao=Number((await tx.query<{versao:string}>("UPDATE atendimento_operacao.email_campanha SET situacao=$2,motivo_pausa=null,versao=versao+1,atualizada_em=now() WHERE id=$1 RETURNING versao",[p.id,situacao])).rows[0].versao);
    await this.op.repo.auditar(tx,i,p.id as string,'disparos_email_'+p.acao,versao);
    return {id:p.id as string,versao,situacao};
   },()=>this.op.repo.exigir(tx,i,'configurar'));
  });
 }

 async salvarRegras(i:IdentidadeOperacao,entrada:unknown){
  const p=campos(entrada,['regras','versao','idempotencia']);validarVersaoOperacao(p.versao);validarIdOperacao(p.idempotencia);const regras=validarRegrasEmail(p.regras);
  return this.op.repo.transacao(async tx=>{
   await this.op.repo.exigir(tx,i,'configurar');
   return this.op.repo.comando(tx,i,p.idempotencia as string,p,async()=>{
    const versao=await guardarRegrasTx(tx,CHAVE_REGRAS_EMAIL,regras,p.versao as number);
    await this.op.repo.auditar(tx,i,CHAVE_REGRAS_EMAIL,'configurar_disparos_email_regras',versao);
    return {versao};
   },()=>this.op.repo.exigir(tx,i,'configurar'));
  });
 }

 /** Teste para um e-mail da equipe cadastrado nas Regras. */
 async testar(i:IdentidadeOperacao,entrada:unknown){
  await this.op.repo.transacao(tx=>this.op.repo.exigir(tx,i,'configurar'));
  if(!this.op.envio?.ligado())throw Error('DISPARO_TESTE_DESLIGADO');
  const p=campos(entrada,['conteudo','campanha','email','idempotencia']);validarIdOperacao(p.idempotencia);
  const email=typeof p.email==='string'?emailDisparo(p.email):null;
  if(!email)throw Error('DISPARO_EMAIL_TESTE_INVALIDO');
  if(typeof p.campanha!=='string'||!p.campanha.trim()||p.campanha.length>120||/[\x00-\x1f]/.test(p.campanha))throw Error('DISPARO_NOME_INVALIDO');
  return this.op.envio.testar(i,{conteudo:conteudoGuardado(p.conteudo),campanha:p.campanha.trim(),email,idempotencia:p.idempotencia as string});
 }
}

function enviar(res:ServerResponse,valor:unknown,head=false){res.writeHead(200,{'Content-Type':'application/json; charset=utf-8'});res.end(head?undefined:JSON.stringify(valor));}
/** Chamada depois de sessão HUB, origem e CSRF do handler operacional, antes da extensão do WhatsApp. */
export function criarExtensaoDisparosEmail(s:ServicoDisparosEmail){
 const rotas:Record<string,(i:IdentidadeOperacao,p:unknown)=>Promise<unknown>>={
  '/lista':(i,p)=>s.conferir(i,p),'/imagem':(i,p)=>s.guardarImagem(i,p),'/campanha':(i,p)=>s.salvarCampanha(i,p),'/campanha/acao':(i,p)=>s.agir(i,p),'/regras':(i,p)=>s.salvarRegras(i,p),'/teste':(i,p)=>s.testar(i,p)};
 return async(req:IncomingMessage,res:ServerResponse,i:IdentidadeOperacao,p?:Record<string,unknown>)=>{
  const u=new URL(req.url??'/','https://atendimento.grazinghub.com.br'),path=u.pathname.slice(prefixo.length),metodo=req.method??'GET',raiz='/disparos/email';
  if(path!==raiz&&!path.startsWith(raiz+'/'))return false;
  const resto=path.slice(raiz.length);
  if(['GET','HEAD'].includes(metodo)){if(resto!==''&&resto!=='/feed')return false;enviar(res,resto?await s.feed(i,u):await s.painel(i),metodo==='HEAD');return true;}
  if(metodo!=='POST'||!Object.hasOwn(rotas,resto))return false;
  enviar(res,await rotas[resto](i,p));return true;
 };
}

/** Foto pública do e-mail: quem abre a mensagem não tem sessão. Só responde ao resumo exato. */
export function criarRotaImagemEmail(banco:Pick<Pool,'query'>){
 return async(req:IncomingMessage,res:ServerResponse,caminho:string)=>{
  if(!caminho.startsWith(CAMINHO_IMAGEM_EMAIL))return false;
  const m=/^([a-f0-9]{64})\.(jpg|png)$/.exec(caminho.slice(CAMINHO_IMAGEM_EMAIL.length)),valido=m&&['GET','HEAD'].includes(req.method??'');
  const f=valido?(await banco.query<{mime:string;bytes:Buffer}>('SELECT mime,bytes FROM atendimento_operacao.email_imagem WHERE resumo=$1 AND mime=$2',[m[1],m[2]==='png'?'image/png':'image/jpeg'])).rows[0]:undefined;
  if(!f){res.writeHead(404,{'Content-Type':'text/plain; charset=utf-8'});res.end();return true;}
  res.writeHead(200,{'Content-Type':f.mime,'Content-Length':String(f.bytes.length),'Cache-Control':'public, max-age=31536000, immutable','Cross-Origin-Resource-Policy':'cross-origin','Content-Security-Policy':"default-src 'none'; sandbox"});
  res.end(req.method==='HEAD'?undefined:f.bytes);return true;
 };
}
