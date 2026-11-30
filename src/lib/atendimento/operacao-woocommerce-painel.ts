import 'server-only';
import type {IncomingMessage,ServerResponse} from 'node:http';
import type {RepositorioOperacaoPg} from './operacao-repositorio-pg';
import type {IdentidadeOperacao} from './operacao-tipos';
import {modeloTextoSuportadoOperacao,variaveisModeloOperacao} from './operacao-modelos';
import {hashWoo,montarRegraPedidoWoo,tipoRegraPainelWoo,parametrosRegraWoo,analisarPedidoWoo,REGRAS_PEDIDO_WOO,TIPOS_REGRA_PEDIDO_WOO,CAMPOS_VARIAVEL_WOO,type RegraAutomacaoWoo,type TipoRegraPedidoWoo,type CampoVariavelWoo} from './operacao-woocommerce-automacoes';

type Objeto=Record<string,unknown>;
const objeto=(v:unknown):v is Objeto=>!!v&&typeof v==='object'&&!Array.isArray(v);
const prefixo='/api/atendimento/operacao';
const IDS_REGRAS=TIPOS_REGRA_PEDIDO_WOO.map(t=>REGRAS_PEDIDO_WOO[t].id);

export type ModeloPedidoWoo={id:string;nome:string;idioma:string;categoria:string|null;cabecalho:string|null;corpo:string;rodape:string|null;variaveis:string[];posicoes:number;suportado:boolean};
export type RegraPedidoPainelWoo={tipo:TipoRegraPedidoWoo;ativa:boolean;modeloId:string|null;camposVariaveis:CampoVariavelWoo[];versao:number;atualizadaEm:string|null;integra:boolean};
export type ExecucaoPedidoPainelWoo={id:string;pedido:string;tipo:TipoRegraPedidoWoo;estado:string;codigo:string|null;criadaEm:string;enfileiradaEm:string|null;conversaId:string|null;mensagemEstado:string|null};

type LinhaModelo={id:string;nome:string;idioma:string;categoria:string|null;componentes:unknown};
/** Texto do template para a tela. `variaveis` segue a ordem do envio
 * (`header:1`, depois `1`, `2`…); cada uma recebe um campo do pedido. */
export function resumoModeloPedidoWoo(m:LinhaModelo):ModeloPedidoWoo{
 const c=Array.isArray(m.componentes)?m.componentes.filter(objeto):[];
 const texto=(tipo:string)=>{const x=c.find(v=>v.type===tipo);return typeof x?.text==='string'?x.text:null;};
 const variaveis=variaveisModeloOperacao(m.componentes);
 return {id:m.id,nome:m.nome,idioma:m.idioma,categoria:typeof m.categoria==='string'?m.categoria:null,cabecalho:texto('HEADER'),corpo:texto('BODY')??'',rodape:texto('FOOTER'),variaveis,posicoes:variaveis.length,suportado:modeloTextoSuportadoOperacao(m.componentes)};
}
const instante=(v:unknown)=>v instanceof Date?v.toISOString():typeof v==='string'?new Date(v).toISOString():null;

/** Leitura e edição das duas notificações de pedido. A liberação dos envios
 * continua na configuração do servidor; salvar aqui não liga a recepção. */
export class ServicoPainelPedidosWoo{
 constructor(readonly op:{repo:RepositorioOperacaoPg;empresaId:string}){}
 async listar(i:IdentidadeOperacao){
  return this.op.repo.transacao(async tx=>{
   await this.op.repo.exigir(tx,i,'automacoes.visualizar');
   const linhas=(await tx.query<{id:string;conteudo:RegraAutomacaoWoo;hash:string;versao:string;importada_em:Date}>('SELECT id,conteudo,hash,versao,importada_em FROM atendimento_operacao.woo_regra WHERE empresa_id=$1 AND id=ANY($2::uuid[])',[this.op.empresaId,IDS_REGRAS])).rows;
   const regras:RegraPedidoPainelWoo[]=TIPOS_REGRA_PEDIDO_WOO.map(tipo=>{
    const l=linhas.find(x=>x.id===REGRAS_PEDIDO_WOO[tipo].id),r=l&&l.hash===hashWoo(l.conteudo)&&tipoRegraPainelWoo(l.conteudo)===tipo?l.conteudo:null;
    return {tipo,ativa:r?.ativa??false,modeloId:r?.modeloId??null,camposVariaveis:r?.camposVariaveis??[],versao:l?Number(l.versao):0,atualizadaEm:l?instante(l.importada_em):null,integra:!l||!!r};
   });
   const modelos=(await tx.query<LinhaModelo>("SELECT id,nome,idioma,categoria,componentes FROM atendimento_operacao.modelo WHERE estado='APPROVED' ORDER BY nome,idioma,id")).rows.map(resumoModeloPedidoWoo);
   const tipoPorId=new Map(TIPOS_REGRA_PEDIDO_WOO.map(t=>[REGRAS_PEDIDO_WOO[t].id,t]));
   const execucoes:ExecucaoPedidoPainelWoo[]=(await tx.query('SELECT e.id,e.external_id,e.regra_id,e.estado,e.codigo,e.criada_em,e.enfileirada_em,i.conversa_id,m.estado mensagem_estado FROM atendimento_operacao.woo_execucao e LEFT JOIN atendimento_operacao.intencao i ON i.id=e.intencao_id LEFT JOIN atendimento_operacao.mensagem m ON m.id=i.mensagem_id WHERE e.empresa_id=$1 AND e.regra_id=ANY($2::uuid[]) ORDER BY e.criada_em DESC,e.id LIMIT 30',[this.op.empresaId,IDS_REGRAS])).rows.map(e=>({id:e.id,pedido:e.external_id,tipo:tipoPorId.get(e.regra_id)!,estado:e.estado,codigo:e.codigo??null,criadaEm:instante(e.criada_em)!,enfileiradaEm:instante(e.enfileirada_em),conversaId:e.conversa_id??null,mensagemEstado:e.mensagem_estado??null}));
   return {regras,modelos,execucoes};
  });
 }
 async configurar(i:IdentidadeOperacao,p:unknown){
  if(!objeto(p)||Object.keys(p).some(k=>!['tipo','ativa','modeloId','camposVariaveis','versao','idempotencia'].includes(k)))throw Error('OPERACAO_ENTRADA_INVALIDA');
  const {tipo,ativa,modeloId,camposVariaveis,versao,idempotencia}=p;
  if(typeof tipo!=='string'||!Object.hasOwn(REGRAS_PEDIDO_WOO,tipo)||typeof ativa!=='boolean'||typeof modeloId!=='string'||!modeloId||modeloId.length>180||!Array.isArray(camposVariaveis)||camposVariaveis.length>20||camposVariaveis.some(c=>!CAMPOS_VARIAVEL_WOO.includes(c as CampoVariavelWoo))||typeof versao!=='number'||!Number.isSafeInteger(versao)||versao<0||typeof idempotencia!=='string')throw Error('WOO_REGRA_PAINEL_INVALIDA');
  const t=tipo as TipoRegraPedidoWoo,id=REGRAS_PEDIDO_WOO[t].id;
  return this.op.repo.transacao(async tx=>{
   await this.op.repo.exigir(tx,i,'automacoes.editar');
   return this.op.repo.comando(tx,i,idempotencia,p,async()=>{
    await tx.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['woo-painel:'+this.op.empresaId+':'+t]);
    const atual=(await tx.query('SELECT versao FROM atendimento_operacao.woo_regra WHERE empresa_id=$1 AND id=$2 FOR UPDATE',[this.op.empresaId,id])).rows[0];
    if(Number(atual?.versao??0)!==versao)throw Error('OPERACAO_CONFLITO');
    const m=(await tx.query<LinhaModelo>("SELECT id,nome,idioma,categoria,componentes FROM atendimento_operacao.modelo WHERE id=$1 AND estado='APPROVED'",[modeloId])).rows[0];
    if(!m)throw Error('WOO_MODELO_NAO_APROVADO');
    const resumo=resumoModeloPedidoWoo(m);if(!resumo.suportado)throw Error('WOO_MODELO_INCOMPATIVEL');if(camposVariaveis.length!==resumo.posicoes)throw Error('WOO_MAPA_VARIAVEL_INVALIDO');
    const regra=montarRegraPedidoWoo(t,{ativa,modeloId,camposVariaveis:camposVariaveis as CampoVariavelWoo[]});
    // Um pedido fictício prova que cada variável tem um valor antes de salvar.
    parametrosRegraWoo(regra,analisarPedidoWoo({id:1,status:regra.estados[0],billing:{first_name:'Validação fictícia',phone:'5511999999001'}}),m.componentes);
    const origem={fonte:'painel',tipo:t,autorId:i.id};
    const r=await tx.query('INSERT INTO atendimento_operacao.woo_regra(empresa_id,id,modelo_id,conteudo,origem,hash,origem_hash) VALUES($1,$2,$3,$4::jsonb,$5::jsonb,$6,$7) ON CONFLICT(empresa_id,id) DO UPDATE SET modelo_id=excluded.modelo_id,conteudo=excluded.conteudo,origem=excluded.origem,hash=excluded.hash,origem_hash=excluded.origem_hash,versao=atendimento_operacao.woo_regra.versao+1,importada_em=now() RETURNING versao',[this.op.empresaId,id,modeloId,JSON.stringify(regra),JSON.stringify(origem),hashWoo(regra),hashWoo(origem)]);
    const nova=Number(r.rows[0].versao);await this.op.repo.auditar(tx,i,id,'woo_regra_configurar',nova);
    return {tipo:t,versao:nova};
   });
  });
 }
}

function enviar(res:ServerResponse,valor:unknown,head=false){res.writeHead(200,{'Content-Type':'application/json; charset=utf-8'});res.end(head?undefined:JSON.stringify(valor));}
/** Chamada depois de sessão HUB, origem e CSRF do handler operacional. */
export function criarExtensaoPedidosWoo(s:ServicoPainelPedidosWoo){
 return async(req:IncomingMessage,res:ServerResponse,i:IdentidadeOperacao,p?:Record<string,unknown>)=>{
  const path=new URL(req.url??'/','https://atendimento.grazinghub.com.br').pathname.slice(prefixo.length),metodo=req.method??'GET';
  if(path==='/automacoes/pedidos'&&['GET','HEAD'].includes(metodo)){enviar(res,await s.listar(i),metodo==='HEAD');return true;}
  if(path==='/automacoes/pedidos/configurar'&&metodo==='POST'){enviar(res,await s.configurar(i,p));return true;}
  return false;
 };
}
