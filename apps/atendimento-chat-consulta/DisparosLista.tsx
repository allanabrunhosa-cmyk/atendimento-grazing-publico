import {useState,type DragEvent} from 'react';
import {ClipboardPaste,FileSpreadsheet,TriangleAlert,Upload} from 'lucide-react';
import {LIMITE_LISTA_DISPARO,MOTIVOS_EXCLUSAO,colunasListaDisparo,formatarTelefoneDisparo,tabelaListaDisparo,type ColunasListaDisparo,type ConferenciaListaDisparo,type LeituraListaDisparo} from '../../src/lib/atendimento/operacao-disparos';
import {qtd} from './disparos-ui';

/** O que foi lido do arquivo ou do texto colado, antes de virar lista de contatos. */
export type EntradaListaDisparo={nome:string;linhas:string[][];colunas:ColunasListaDisparo};
type Propriedades={entrada:EntradaListaDisparo|null;mudar:(e:EntradaListaDisparo|null)=>void;leitura:LeituraListaDisparo|null;conferencia:ConferenciaListaDisparo|null;pode:boolean};
const TAMANHO_MAXIMO=2*1024*1024,MOSTRAR=5;

/** Lê o texto da lista. Devolve a mensagem de erro, ou null se deu certo. */
export function lerListaDisparo(texto:string,nome:string):EntradaListaDisparo|string{
 const linhas=tabelaListaDisparo(texto);
 if(!linhas.length)return 'A lista está vazia.';
 if(linhas.length>LIMITE_LISTA_DISPARO+1)return `A lista tem ${qtd(linhas.length)} linhas. O limite é ${qtd(LIMITE_LISTA_DISPARO)}: divida em arquivos menores.`;
 const colunas=colunasListaDisparo(linhas);
 if(!colunas)return 'Não achei uma coluna com telefones. Confira se os números têm DDD.';
 return {nome,linhas,colunas};
}
/** Excel no Windows salva o .csv em Latin-1; se o UTF-8 não fecha, lê de novo assim. */
export async function textoDoArquivo(arquivo:File){
 const bytes=await arquivo.arrayBuffer(),utf8=new TextDecoder('utf-8').decode(bytes);
 return utf8.includes('�')?new TextDecoder('windows-1252').decode(bytes):utf8;
}

/** Etapa Público: a equipe sobe a lista pronta; a central acha as colunas e mostra quem fica de fora. */
export default function DisparosLista({entrada,mudar,leitura,conferencia,pode}:Propriedades){
 const [erro,setErro]=useState(''),[colado,setColado]=useState(''),[arrastando,setArrastando]=useState(false);
 function usar(r:EntradaListaDisparo|string){if(typeof r==='string'){setErro(r);return;}setErro('');mudar(r);}
 async function arquivo(a:File|undefined){
  if(!a)return;
  if(!/\.(csv|txt)$/i.test(a.name)){setErro(/\.xlsx?$/i.test(a.name)?'Este arquivo é do Excel. Salve como .csv (Arquivo › Salvar como › CSV) e escolha de novo.':'Escolha um arquivo .csv.');return;}
  if(a.size>TAMANHO_MAXIMO){setErro('O arquivo passa de 2 MB. Deixe só as colunas de nome e telefone.');return;}
  usar(lerListaDisparo(await textoDoArquivo(a),a.name.slice(0,120)));
 }
 function soltar(e:DragEvent<HTMLLabelElement>){e.preventDefault();setArrastando(false);if(pode)void arquivo(e.dataTransfer.files[0]);}
 const coluna=(campo:'telefone'|'nome',valor:number|null)=>entrada&&mudar({...entrada,colunas:{...entrada.colunas,[campo]:valor}});

 if(!entrada||!leitura)return <fieldset className="disparos-campo"><legend>Lista de contatos</legend>
  <label className={'disparos-arquivo'+(arrastando?' arrastando':'')+(!pode?' desligado':'')} onDragOver={e=>{e.preventDefault();setArrastando(true);}} onDragLeave={()=>setArrastando(false)} onDrop={soltar}>
   <Upload size={22} aria-hidden="true"/><b>Escolher arquivo .csv</b><span>ou arraste para cá</span>
   <input type="file" accept=".csv,.txt,text/csv,text/plain" disabled={!pode} aria-label="Arquivo da lista" onChange={e=>{void arquivo(e.target.files?.[0]);e.target.value='';}}/>
  </label>
  <p className="disparos-ajuda">Uma linha por contato, com o telefone e o DDD. A coluna de nome é opcional e preenche o {'{{1}}'}. No Excel: Salvar como › CSV. Nas Planilhas Google: Arquivo › Fazer download › CSV.</p>
  <details className="disparos-colar"><summary><ClipboardPaste size={15} aria-hidden="true"/>Ou colar os números</summary>
   <textarea className="field" rows={6} aria-label="Números colados" placeholder={'Maria; (11) 98765-4321\nJoão; 21 99876-5432'} value={colado} disabled={!pode} onChange={e=>setColado(e.target.value.slice(0,400000))}/>
   <button type="button" className="btn" disabled={!pode||!colado.trim()} onClick={()=>usar(lerListaDisparo(colado,'Números colados'))}>Usar estes números</button>
  </details>
  {erro&&<div className="disparos-faixa disparos-tinta-perigo" role="alert"><TriangleAlert size={16} aria-hidden="true"/><span>{erro}</span></div>}
 </fieldset>;

 const {colunas}=entrada,foraServidor=conferencia?.fora??[];
 const saemServidor=(conferencia?.exclusoes??[]).filter(x=>x.motivo!=='telefone_invalido'&&x.motivo!=='repetido').reduce((s,x)=>s+x.quantidade,0);
 return <fieldset className="disparos-campo"><legend>Lista de contatos</legend>
  <div className="disparos-lista-topo">
   <FileSpreadsheet size={20} aria-hidden="true"/>
   <span><strong>{entrada.nome}</strong><small>{qtd(leitura.linhas)} {leitura.linhas===1?'linha':'linhas'}{colunas.cabecalho?' · a primeira linha é de títulos':''}</small></span>
   <span className="flex-spacer"/>
   <button type="button" className="btn" disabled={!pode} onClick={()=>{setColado('');mudar(null);}}>Trocar lista</button>
  </div>
  {colunas.titulos.length>1&&<div className="disparos-em-linha">Telefone na coluna <select className="field" aria-label="Coluna do telefone" value={colunas.telefone} disabled={!pode} onChange={e=>coluna('telefone',Number(e.target.value))}>{colunas.titulos.map((t,i)=><option key={i} value={i}>{t}</option>)}</select> e nome na <select className="field" aria-label="Coluna do nome" value={colunas.nome??''} disabled={!pode} onChange={e=>coluna('nome',e.target.value===''?null:Number(e.target.value))}><option value="">sem nome</option>{colunas.titulos.map((t,i)=>i===colunas.telefone?null:<option key={i} value={i}>{t}</option>)}</select></div>}
  <div className="disparos-lista-numeros">
   <span className="disparos-tinta-ok"><b>{qtd(leitura.contatos.length)}</b> {leitura.contatos.length===1?'telefone válido':'telefones válidos'}</span>
   {leitura.invalidos.length>0&&<span className="disparos-tinta-perigo"><b>{qtd(leitura.invalidos.length)}</b> {leitura.invalidos.length===1?'inválido':'inválidos'}</span>}
   {leitura.repetidos>0&&<span className="disparos-tinta-aviso"><b>{qtd(leitura.repetidos)}</b> {leitura.repetidos===1?'repetido':'repetidos'}</span>}
   {saemServidor>0&&<span className="disparos-tinta-aviso"><b>{qtd(saemServidor)}</b> {saemServidor===1?'sai':'saem'} pelas regras</span>}
  </div>
  {leitura.contatos.length>0&&<table className="disparos-tabela"><caption className="disparos-ajuda" style={{captionSide:'top',textAlign:'left',padding:'0 0 6px'}}>Primeiras linhas, como vão sair</caption><thead><tr><th>Nome no {'{{1}}'}</th><th>Telefone</th></tr></thead><tbody>{leitura.contatos.slice(0,MOSTRAR).map(c=><tr key={c.telefone}><td>{c.nome||<span className="muted">sem nome</span>}</td><td>{formatarTelefoneDisparo(c.telefone)}</td></tr>)}</tbody></table>}
  {(leitura.invalidos.length>0||foraServidor.length>0)&&<details className="disparos-colar"><summary>Ver quem fica de fora</summary>
   <table className="disparos-tabela"><thead><tr><th>Contato</th><th>Motivo</th></tr></thead><tbody>
    {foraServidor.map(f=><tr key={f.telefone}><td>{f.nome?<><strong>{f.nome}</strong><br/></>:null}<span className="muted">{f.telefone}</span></td><td>{MOTIVOS_EXCLUSAO[f.motivo]}</td></tr>)}
    {leitura.invalidos.slice(0,50).map((v,i)=><tr key={'i'+i}><td><span className="muted">{v.slice(0,80)||'(vazio)'}</span></td><td>{MOTIVOS_EXCLUSAO.telefone_invalido}</td></tr>)}
   </tbody></table>
   {(saemServidor>foraServidor.length||leitura.invalidos.length>50)&&<p className="disparos-ajuda">Mostrando parte da lista. As contas ao lado valem para todos.</p>}
  </details>}
  {!leitura.contatos.length&&<div className="disparos-faixa disparos-tinta-perigo" role="alert"><TriangleAlert size={16} aria-hidden="true"/><span>Nenhum telefone válido nesta coluna. Confira a coluna do telefone ou troque a lista.</span></div>}
 </fieldset>;
}
