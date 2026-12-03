import { useEffect, useMemo, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { Escolha } from './operacao-ui';
import type { CampoNotificacaoPedido, ClienteOperacao, ExecucaoNotificacaoPedido, ModeloNotificacaoPedido, NotificacoesPedidoOperacao, RegraNotificacaoPedido, SessaoOperacao, StatusAutomacoesPedido, TipoNotificacaoPedido } from './operacao-api';
import './NotificacoesPedidoOperacao.css';

type Propriedades={cliente:ClienteOperacao;sessao:SessaoOperacao;falhar:(e:unknown)=>void;avisar:(s:string)=>void};
const data=(s:string)=>new Date(s).toLocaleString('pt-BR');
const TIPOS:Record<TipoNotificacaoPedido,{titulo:string;quando:string;trava:string}>={
 pedido_pago:{titulo:'Pedido recebido',quando:'Dispara quando o pedido fica Pago Online ou Pago Manual / Confirmado.',trava:'Vale para qualquer data de entrega, inclusive retirada na loja. Cada pedido recebe este aviso uma vez.'},
 saiu_entrega:{titulo:'Saiu para entrega',quando:'Dispara quando o pedido fica Retirado.',trava:'Só pedidos com entrega (não vale para retirada na loja) e com entrega marcada para hoje.'},
 pedido_entregue:{titulo:'Pedido entregue',quando:'Dispara quando o pedido fica Entregue.',trava:'Vale para entrega e retirada na loja, com entrega marcada para hoje ou ontem.'},
};
const CAMPOS:{valor:CampoNotificacaoPedido;rotulo:string;exemplo:string}[]=[{valor:'billing.first_name',rotulo:'Primeiro nome do cliente',exemplo:'Maria'},{valor:'id',rotulo:'Número do pedido',exemplo:'12345'}];
const CATEGORIAS:Record<string,string>={MARKETING:'marketing',UTILITY:'utilidade',AUTHENTICATION:'autenticação'};
const MOTIVOS:Record<string,string>={RETIRADA_NA_LOJA:'Não enviada: retirada na loja',FORA_DO_DIA_DA_ENTREGA:'Não enviada: a entrega não é hoje',ENTREGA_FORA_DE_HOJE_OU_ONTEM:'Não enviada: a entrega não é de hoje nem de ontem',ENTREGA_NO_PASSADO:'Não enviada: a data de entrega já passou',PEDIDO_ANTIGO:'Não enviada: pedido antigo',PAGAMENTO_ANTIGO:'Não enviada: pago antes de ontem',DATA_ENTREGA_AUSENTE:'Não enviada: pedido sem data de entrega',METODO_ENTREGA_AUSENTE:'Não enviada: pedido sem forma de entrega',METODO_ENTREGA_DIFERENTE:'Não enviada: forma de entrega diferente',STATUS_ALTERADO:'Cancelada: o status mudou antes do envio',REGRA_ALTERADA:'Cancelada: a notificação foi alterada antes do envio',REGRA_FORA_DO_PAINEL:'Cancelada: regra antiga, fora do painel',DESTINATARIO_ALTERADO:'Cancelada: o telefone do pedido mudou',EVENTO_DIVERGENTE:'Cancelada: dados do pedido não conferem'};
const ESPERAS:Record<string,string>={MODELO_NAO_APROVADO:'Aguardando: template não aprovado',DESTINATARIO_AMBIGUO:'Aguardando: telefone do pedido inválido',IDENTIDADE_CONFLITO:'Aguardando: telefone ligado a outro contato',MODELO_OU_VARIAVEIS_INCOMPATIVEIS:'Aguardando: template incompatível',DESTINATARIO_ALTERADO:'Aguardando: telefone do pedido mudou'};
const MENSAGEM:Record<string,string>={pendente:'Enviando',processando:'Enviando',aceito:'Enviada',aceito_simulado:'Enviada (teste)',entregue:'Entregue',lido:'Lida',recusado:'Recusada pela Meta',incerto:'Resultado incerto',cancelado:'Cancelada'};
export function situacaoExecucaoPedido(e:ExecucaoNotificacaoPedido){
 if(e.estado==='cancelada')return MOTIVOS[e.codigo??'']??'Cancelada';
 if(e.estado==='pendente')return ESPERAS[e.codigo??'']??'Na fila';
 return MENSAGEM[e.mensagemEstado??'']??'Na fila de envio';
}
/** Cada variável do template tem o seu campo, na ordem do envio: cabeçalho, depois texto. */
const rotuloVariavel=(chave:string)=>chave.startsWith('header:')?`Cabeçalho {{${chave.slice(7)}}}`:`Texto {{${chave}}}`;
/** Sugestão inicial: "pedido {{n}}" vira número do pedido; o resto, primeiro nome. */
export function camposSugeridosPedido(m:Pick<ModeloNotificacaoPedido,'cabecalho'|'corpo'|'variaveis'>):CampoNotificacaoPedido[]{
 return m.variaveis.map(chave=>{const cabecalho=chave.startsWith('header:'),n=cabecalho?chave.slice(7):chave,texto=(cabecalho?m.cabecalho:m.corpo)??'',i=texto.indexOf(`{{${n}}}`);return i>=0&&/pedido\s*(n[º°o.]?\s*)?#?\s*$/i.test(texto.slice(Math.max(0,i-24),i))?'id':'billing.first_name';});
}
function preencher(texto:string,prefixo:''|'header:',variaveis:string[],campos:CampoNotificacaoPedido[]){return texto.replace(/\{\{([1-9]\d*)\}\}/g,(m,n)=>CAMPOS.find(c=>c.valor===campos[variaveis.indexOf(prefixo+n)])?.exemplo??m);}

function RegraNotificacao({regra,modelos,pode,salvar}:{regra:RegraNotificacaoPedido;modelos:ModeloNotificacaoPedido[];pode:boolean;salvar:(r:{ativa:boolean;modeloId:string;camposVariaveis:CampoNotificacaoPedido[]})=>Promise<void>}){
 const t=TIPOS[regra.tipo],[ativa,setAtiva]=useState(regra.ativa),[modeloId,setModeloId]=useState(regra.modeloId??''),[campos,setCampos]=useState(regra.camposVariaveis),[ocupado,setOcupado]=useState(false);
 const suportados=useMemo(()=>modelos.filter(m=>m.suportado),[modelos]),modelo=suportados.find(m=>m.id===modeloId),salvoAusente=!!regra.modeloId&&!modelos.some(m=>m.id===regra.modeloId);
 const dirty=ativa!==regra.ativa||modeloId!==(regra.modeloId??'')||campos.join('|')!==regra.camposVariaveis.join('|'),valido=!!modelo&&campos.length===modelo.posicoes,id='notificacao-'+regra.tipo;
 function escolherModelo(v:string){setModeloId(v);const m=suportados.find(x=>x.id===v);setCampos(m?(v===regra.modeloId&&regra.camposVariaveis.length===m.posicoes?regra.camposVariaveis:camposSugeridosPedido(m)):[]);}
 async function enviar(){if(!modelo||!valido||!pode)return;setOcupado(true);try{await salvar({ativa,modeloId,camposVariaveis:campos});}finally{setOcupado(false);}}
 return <section className="notificacao-pedido" aria-labelledby={id}><h3 id={id}>{t.titulo}</h3><p>{t.quando}</p><p className="muted">{t.trava}</p>
  {!regra.integra&&<p className="chip envios-desarmados">A regra salva no servidor não confere com esta notificação. Salve de novo para regravar.</p>}
  <label className="operacao-check"><input type="checkbox" checked={ativa} disabled={ocupado||!pode} onChange={e=>setAtiva(e.target.checked)}/>Notificação ligada</label>
  <label htmlFor={id+'-modelo'}>Template</label>
  <Escolha id={id+'-modelo'} label={'Template de '+t.titulo} value={modeloId} disabled={ocupado||!pode} onChange={escolherModelo} options={[{valor:'',rotulo:'Escolha um template aprovado'},...suportados.map(m=>({valor:m.id,rotulo:`${m.nome} (${m.idioma})${m.categoria?' · '+(CATEGORIAS[m.categoria]??m.categoria.toLowerCase()):''}`}))]}/>
  {salvoAusente&&<p className="chip envios-desarmados">O template salvo não está mais aprovado. Escolha outro para voltar a enviar.</p>}
  {modelo?.categoria==='MARKETING'&&<p className="chip envios-desarmados">Template de marketing: a Meta limita quantas mensagens de marketing cada pessoa recebe e pode bloquear o envio (erro 131049). Prefira um template de utilidade.</p>}
  {modelo&&modelo.posicoes>0&&<div className="notificacao-variaveis">{modelo.variaveis.map((chave,k)=><div key={chave}><label htmlFor={`${id}-variavel-${k+1}`}>{rotuloVariavel(chave)}</label><Escolha id={`${id}-variavel-${k+1}`} label={`${rotuloVariavel(chave)} de ${t.titulo}`} value={campos[k]??''} disabled={ocupado||!pode} onChange={v=>setCampos(l=>l.map((x,j)=>j===k?v as CampoNotificacaoPedido:x))} options={CAMPOS.map(({valor,rotulo})=>({valor,rotulo}))}/></div>)}</div>}
  {modelo&&<figure className="notificacao-previa"><figcaption className="muted">Prévia com dados de exemplo</figcaption>{modelo.cabecalho&&<strong>{preencher(modelo.cabecalho,'header:',modelo.variaveis,campos)}</strong>}<p>{preencher(modelo.corpo,'',modelo.variaveis,campos)}</p>{modelo.rodape&&<small className="muted">{modelo.rodape}</small>}</figure>}
  <div className="toolbar"><button className="btn primary" disabled={ocupado||!pode||!dirty||!valido} onClick={()=>void enviar()}>Salvar {t.titulo.toLowerCase()}</button></div>
 </section>;
}

/** Status do servidor e as notificações de pedido. Salvar não liga a recepção nem os envios. */
export default function NotificacoesPedidoOperacao({cliente,sessao,falhar,avisar}:Propriedades){
 const [estado,setEstado]=useState<StatusAutomacoesPedido|null>(null),[dados,setDados]=useState<NotificacoesPedidoOperacao|null>(null),[situacao,setSituacao]=useState<'carregando'|'pronto'|'falha'>('carregando'),[rodada,setRodada]=useState(0);
 const pode=sessao.usuario.permissoes.includes('automacoes.editar');
 // Status e regras carregam separados: uma falha não esconde a outra parte, e uma
 // falha no status nunca mostra contagens antigas como atuais.
 useEffect(()=>{let vivo=true;queueMicrotask(async()=>{if(!vivo)return;setSituacao('carregando');
  const [s,d]=await Promise.allSettled([cliente.status(),cliente.notificacoesPedido()]);if(!vivo)return;
  if(s.status==='fulfilled'){setEstado(s.value.woocommerce);setSituacao('pronto');}else{setEstado(null);setSituacao('falha');}
  if(d.status==='fulfilled')setDados(d.value);else setDados(null);
  const erro=s.status==='rejected'?s.reason:d.status==='rejected'?d.reason:null;if(erro)falhar(erro);
 });return()=>{vivo=false;};},[cliente,falhar,rodada]);
 async function salvar(regra:RegraNotificacaoPedido,v:{ativa:boolean;modeloId:string;camposVariaveis:CampoNotificacaoPedido[]}){try{await cliente.configurarNotificacaoPedido({tipo:regra.tipo,...v,versao:regra.versao,idempotencia:crypto.randomUUID()});avisar(`${TIPOS[regra.tipo].titulo}: notificação salva. Ela só envia quando a recepção dos pedidos e os envios estão liberados no servidor.`);setRodada(r=>r+1);}catch(e){falhar(e);}}
 return <section className="operacao-resposta" aria-label="Notificações de pedidos"><h2>Notificações de pedidos</h2>
  {situacao==='carregando'?<p role="status">Conferindo notificações de pedidos…</p>:estado?<>
   <p>Recepção dos pedidos do site: {estado.habilitado?'ligada':'desligada no servidor'}. Envios: {estado.enviosLiberados?'liberados pelo servidor':'desarmados'}. Notificações ligadas: {estado.regras}.</p>
   <p>Na fila: {estado.pendentes}. Transferidas à fila de envio: {estado.enfileiradas}. Canceladas ou não enviadas: {estado.canceladas}.</p>
   <p>Última recepção: {estado.ultimaRecepcao?<time dateTime={estado.ultimaRecepcao}>{data(estado.ultimaRecepcao)}</time>:'Nenhuma recepção registrada.'}</p>
  </>:<p role="status">{situacao==='falha'?'Não foi possível conferir as notificações de pedidos. Atualize para tentar novamente.':'Situação das notificações de pedidos ainda não informada pelo servidor.'}</p>}
  {!dados&&situacao!=='carregando'&&<p role="status">Não foi possível carregar as regras das notificações. Atualize para tentar novamente.</p>}
  {dados&&<>{dados.regras.map(r=><RegraNotificacao key={r.tipo+':'+r.versao} regra={r} modelos={dados.modelos} pode={pode} salvar={v=>salvar(r,v)}/>)}
   {!pode&&<p className="muted">Editar as notificações exige, no HUB, a permissão Atendimento › Configurações gerais › Editar.</p>}
   <section className="notificacao-historico" aria-label="Últimos disparos"><h3>Últimos disparos</h3>{dados.execucoes.length?<ul>{dados.execucoes.map(e=><li key={e.id}><span>Pedido {e.pedido}</span><span>{TIPOS[e.tipo].titulo}</span><span>{situacaoExecucaoPedido(e)}</span><time dateTime={e.criadaEm}>{data(e.criadaEm)}</time></li>)}</ul>:<p className="muted">Nenhum pedido acionou estas notificações ainda.</p>}</section>
  </>}
  <p className="muted">A transferência à fila não comprova entrega. Pausar a Donatella não suspende estas notificações; a recepção e os envios são liberados separadamente no servidor.</p>
  <button className="btn" disabled={situacao==='carregando'} onClick={()=>setRodada(r=>r+1)}><RefreshCw size={16}/>Atualizar notificações de pedidos</button>
 </section>;
}
