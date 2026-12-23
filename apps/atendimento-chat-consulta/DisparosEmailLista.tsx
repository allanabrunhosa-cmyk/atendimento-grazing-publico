import {useState,type DragEvent} from 'react';
import {ClipboardPaste,FileSpreadsheet,TriangleAlert,Upload} from 'lucide-react';
import {MOTIVOS_EXCLUSAO_EMAIL,lerListaEmail,type ConferenciaEmail,type EntradaEmail,type LeituraEmail} from '../../src/lib/atendimento/operacao-disparos-email';
import {textoDoArquivo} from './DisparosLista';
import {qtd} from './disparos-ui';

type Propriedades={entrada:EntradaEmail|null;mudar:(e:EntradaEmail|null)=>void;leitura:LeituraEmail|null;conferencia:ConferenciaEmail|null;pode:boolean};

/** Etapa Público do e-mail: mesma lista .csv do WhatsApp, agora pela coluna de e-mail. */
export default function DisparosEmailLista({entrada,mudar,leitura,conferencia,pode}:Propriedades){
 const [erro,setErro]=useState(''),[colado,setColado]=useState(''),[arrastando,setArrastando]=useState(false);
 function usar(r:EntradaEmail|string){if(typeof r==='string'){setErro(r);return;}setErro('');mudar(r);}
 async function arquivo(a:File|undefined){
  if(!a)return;
  if(!/\.(csv|txt)$/i.test(a.name)){setErro(/\.xlsx?$/i.test(a.name)?'Este arquivo é do Excel. Salve como .csv (Arquivo › Salvar como › CSV) e escolha de novo.':'Escolha um arquivo .csv.');return;}
  if(a.size>2*1024*1024){setErro('O arquivo passa de 2 MB. Deixe só as colunas de nome e e-mail.');return;}
  usar(lerListaEmail(await textoDoArquivo(a),a.name.slice(0,120)));
 }
 function soltar(e:DragEvent<HTMLLabelElement>){e.preventDefault();setArrastando(false);if(pode)void arquivo(e.dataTransfer.files[0]);}
 if(!entrada||!leitura)return <fieldset className="disparos-campo"><legend>Lista de contatos</legend>
  <label className={'disparos-arquivo'+(arrastando?' arrastando':'')+(!pode?' desligado':'')} onDragOver={e=>{e.preventDefault();setArrastando(true);}} onDragLeave={()=>setArrastando(false)} onDrop={soltar}>
   <Upload size={22} aria-hidden="true"/><b>Escolher arquivo .csv</b><span>ou arraste para cá</span>
   <input type="file" accept=".csv,.txt,text/csv,text/plain" disabled={!pode} aria-label="Arquivo da lista de e-mails" onChange={e=>{void arquivo(e.target.files?.[0]);e.target.value='';}}/>
  </label>
  <p className="disparos-ajuda">Uma linha por contato, com o e-mail. A coluna de nome é opcional.</p>
  <details className="disparos-colar"><summary><ClipboardPaste size={15} aria-hidden="true"/>Ou colar os e-mails</summary>
   <textarea className="field" rows={6} aria-label="E-mails colados" placeholder={'Maria; maria@exemplo.com\nJoão; joao@exemplo.com'} value={colado} disabled={!pode} onChange={e=>setColado(e.target.value.slice(0,400000))}/>
   <button type="button" className="btn" disabled={!pode||!colado.trim()} onClick={()=>usar(lerListaEmail(colado,'E-mails colados'))}>Usar estes e-mails</button>
  </details>
  {erro&&<div className="disparos-faixa disparos-tinta-perigo" role="alert"><TriangleAlert size={16} aria-hidden="true"/><span>{erro}</span></div>}
 </fieldset>;
 const {colunas}=entrada,fora=conferencia?.fora??[];
 const coluna=(campo:'email'|'nome',valor:number|null)=>mudar({...entrada,colunas:{...colunas,[campo]:valor}});
 return <fieldset className="disparos-campo"><legend>Lista de contatos</legend>
  <div className="disparos-lista-topo"><FileSpreadsheet size={20} aria-hidden="true"/><span><strong>{entrada.nome}</strong><small>{qtd(leitura.linhas)} {leitura.linhas===1?'linha':'linhas'}</small></span><span className="flex-spacer"/><button type="button" className="btn" disabled={!pode} onClick={()=>{setColado('');mudar(null);}}>Trocar lista</button></div>
  {colunas.titulos.length>1&&<div className="disparos-em-linha">E-mail na coluna <select className="field" aria-label="Coluna do e-mail" value={colunas.email} disabled={!pode} onChange={e=>coluna('email',Number(e.target.value))}>{colunas.titulos.map((t,i)=><option key={i} value={i}>{t}</option>)}</select> e nome na <select className="field" aria-label="Coluna do nome" value={colunas.nome??''} disabled={!pode} onChange={e=>coluna('nome',e.target.value===''?null:Number(e.target.value))}><option value="">sem nome</option>{colunas.titulos.map((t,i)=>i===colunas.email?null:<option key={i} value={i}>{t}</option>)}</select></div>}
  <div className="disparos-lista-numeros"><span className="disparos-tinta-ok"><b>{qtd(leitura.contatos.length)}</b> {leitura.contatos.length===1?'e-mail válido':'e-mails válidos'}</span>{leitura.invalidos.length>0&&<span className="disparos-tinta-perigo"><b>{qtd(leitura.invalidos.length)}</b> {leitura.invalidos.length===1?'inválido':'inválidos'}</span>}{leitura.repetidos>0&&<span className="disparos-tinta-aviso"><b>{qtd(leitura.repetidos)}</b> {leitura.repetidos===1?'repetido':'repetidos'}</span>}</div>
  {leitura.contatos.length>0?<table className="disparos-tabela"><caption className="disparos-ajuda" style={{captionSide:'top',textAlign:'left',padding:'0 0 6px'}}>Primeiras linhas</caption><thead><tr><th>Nome</th><th>E-mail</th></tr></thead><tbody>{leitura.contatos.slice(0,5).map(c=><tr key={c.email}><td>{c.nome||<span className="muted">sem nome</span>}</td><td style={{overflowWrap:'anywhere'}}>{c.email}</td></tr>)}</tbody></table>
   :<div className="disparos-faixa disparos-tinta-perigo" role="alert"><TriangleAlert size={16} aria-hidden="true"/><span>Nenhum e-mail válido nesta coluna. Escolha outra coluna ou troque a lista.</span></div>}
  {(fora.length>0||leitura.invalidos.length>0)&&<details className="disparos-colar"><summary>Ver quem fica de fora</summary><table className="disparos-tabela"><thead><tr><th>Contato</th><th>Motivo</th></tr></thead><tbody>
   {fora.map(f=><tr key={f.email}><td>{f.email}</td><td>{MOTIVOS_EXCLUSAO_EMAIL[f.motivo]}</td></tr>)}
   {leitura.invalidos.slice(0,50).map((v,i)=><tr key={'i'+i}><td><span className="muted">{v.slice(0,80)||'(vazio)'}</span></td><td>{MOTIVOS_EXCLUSAO_EMAIL.email_invalido}</td></tr>)}
  </tbody></table></details>}
 </fieldset>;
}
