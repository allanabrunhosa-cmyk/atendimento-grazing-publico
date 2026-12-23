import {useState,type KeyboardEvent} from 'react';
import {Ban,Inbox,Plus,Radio,SlidersHorizontal,TriangleAlert} from 'lucide-react';
import {porcentagemDisparo} from '../../src/lib/atendimento/operacao-disparos';
import {COMO_SAIU_EMAIL,type CampanhaEmail,type PainelEmail} from '../../src/lib/atendimento/operacao-disparos-email';
import type {ClienteOperacao,SessaoOperacao} from './operacao-api';
import DisparosEmailCampanhas from './DisparosEmailCampanhas';
import DisparosEmailFeed from './DisparosEmailFeed';
import DisparosEmailNova from './DisparosEmailNova';
import DisparosEmailRegras from './DisparosEmailRegras';
import {qtd,quando} from './disparos-ui';

type Aba='feed'|'campanhas'|'nova'|'descadastrados'|'regras';
const ABAS:{id:Aba;nome:string;Icone:typeof Inbox}[]=[{id:'feed',nome:'Feed',Icone:Inbox},{id:'campanhas',nome:'Campanhas',Icone:Radio},{id:'nova',nome:'Nova campanha',Icone:Plus},{id:'descadastrados',nome:'Descadastrados',Icone:Ban},{id:'regras',nome:'Regras',Icone:SlidersHorizontal}];
type Propriedades={cliente:ClienteOperacao;sessao:SessaoOperacao;painel:PainelEmail;falhar:(e:unknown)=>void;avisar:(s:string)=>void;atualizar:()=>void;revisao:number};

/** Canal E-mail da central: as mesmas áreas do WhatsApp, com regras e números próprios. */
export default function DisparosEmail({cliente,sessao,painel,falhar,avisar,atualizar,revisao}:Propriedades){
 const [aba,setAba]=useState<Aba>('feed'),[aberta,setAberta]=useState<string|null>(null),[editando,setEditando]=useState<CampanhaEmail|null>(null);
 const pode=sessao.usuario.permissoes.includes('configurar'),{remetente:r,cota,descadastros:d}=painel,uso=porcentagemDisparo(cota.usados,cota.limiteContatos);
 const irPara=(a:Aba)=>{setAba(a);setEditando(null);},salva=(id:string)=>{setEditando(null);setAberta(id);setAba('campanhas');atualizar();};
 function teclado(e:KeyboardEvent<HTMLDivElement>){let n=ABAS.findIndex(a=>a.id===aba);if(e.key==='ArrowRight')n=(n+1)%ABAS.length;else if(e.key==='ArrowLeft')n=(n+ABAS.length-1)%ABAS.length;else if(e.key==='Home')n=0;else if(e.key==='End')n=ABAS.length-1;else return;e.preventDefault();irPara(ABAS[n].id);e.currentTarget.querySelectorAll<HTMLButtonElement>('[role=tab]')[n]?.focus();}
 return <>
  <div className="disparos-numero" aria-label="Endereço de envio"><span className={'disparos-numero-ponto '+(r.dominioVerificado?'alta':'media')} aria-hidden="true"/><span><strong>{r.nome}</strong> <span className="muted">{r.endereco||'endereço a definir'}</span></span><span className="flex-spacer"/><span>Domínio <strong>{r.dominioVerificado?'verificado':'ainda não verificado'}</strong></span><span>Contatos no plano <strong>{qtd(cota.usados)} de {qtd(cota.limiteContatos)}</strong></span><span className="disparos-barra" role="img" aria-label={`${uso}% dos contatos do mês`}><i style={{width:Math.min(100,uso)+'%'}}/></span></div>
  {!painel.envio&&<div className="disparos-faixa disparos-tinta-aviso" role="status"><TriangleAlert size={17} aria-hidden="true"/><span>O envio de e-mails ainda não está ligado. Dá para montar campanhas e salvar como rascunho.</span></div>}
  {painel.envio&&!sessao.escritasReais&&<div className="disparos-faixa disparos-tinta-aviso" role="status"><TriangleAlert size={17} aria-hidden="true"/><span>Envios reais desarmados: nenhum e-mail desta tela sai para clientes.</span></div>}
  <div className="disparos-abas" role="tablist" aria-label="Áreas dos disparos de e-mail" onKeyDown={teclado}>{ABAS.map(({id,nome,Icone})=><button key={id} id={'aba-email-'+id} role="tab" aria-selected={aba===id} aria-controls={'painel-email-'+id} tabIndex={aba===id?0:-1} className={'disparos-aba'+(aba===id?' ativa':'')} onClick={()=>irPara(id)}><Icone size={17} aria-hidden="true"/>{nome}{id==='campanhas'&&<span className="disparos-contador">{painel.campanhas.length}</span>}{id==='descadastrados'&&<span className="disparos-contador">{qtd(d.total)}</span>}</button>)}</div>
  <div role="tabpanel" id={'painel-email-'+aba} aria-labelledby={'aba-email-'+aba} className="disparos">
   {aba==='feed'&&<DisparosEmailFeed cliente={cliente} campanhas={painel.campanhas} falhar={falhar} revisao={revisao}/>}
   {aba==='campanhas'&&(editando?<DisparosEmailNova key={editando.id+editando.versao} cliente={cliente} painel={painel} pode={pode} falhar={falhar} avisar={avisar} campanha={editando} sair={()=>setEditando(null)} salva={salva}/>:<DisparosEmailCampanhas cliente={cliente} painel={painel} selecionada={aberta} selecionar={setAberta} pode={pode} falhar={falhar} avisar={avisar} atualizar={atualizar} nova={()=>irPara('nova')} editar={c=>{setAberta(c.id);setEditando(c);}}/>)}
   {aba==='nova'&&<DisparosEmailNova cliente={cliente} painel={painel} pode={pode} falhar={falhar} avisar={avisar} salva={salva}/>}
   {aba==='descadastrados'&&<section className="panel"><div className="disparos-cabeca"><h2>Descadastrados do e-mail</h2><span className="disparos-etiqueta">{qtd(d.total)} contatos</span></div><p className="muted">Não recebem mais nenhuma campanha de e-mail. A lista do WhatsApp é separada.</p>{d.registros.length?<table className="disparos-tabela"><thead><tr><th>Contato</th><th>Como saiu</th><th>Campanha</th><th>Quando</th></tr></thead><tbody>{d.registros.map(x=><tr key={x.id}><td><strong>{x.nome}</strong><br/><span className="muted">{x.email}</span></td><td>{COMO_SAIU_EMAIL[x.como]}</td><td>{x.campanha??'—'}</td><td>{quando(x.em)}</td></tr>)}</tbody></table>:<p className="disparos-vazio">Ninguém saiu da lista até agora.</p>}</section>}
   {aba==='regras'&&<DisparosEmailRegras key={painel.versaoRegras} cliente={cliente} painel={painel} pode={pode} falhar={falhar} avisar={avisar} salvas={atualizar}/>}
  </div>
 </>;
}
