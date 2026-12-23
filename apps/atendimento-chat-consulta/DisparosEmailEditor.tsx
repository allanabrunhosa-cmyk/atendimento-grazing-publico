import {useRef,useState} from 'react';
import {ImagePlus,TriangleAlert,X} from 'lucide-react';
import {LIMITE_IMAGEM_EMAIL,LIMITE_PRODUTOS_EMAIL,MODELOS_EMAIL,type ConteudoEmail,type ModeloEmail,type ProdutoEmail} from '../../src/lib/atendimento/operacao-disparos-email';
import {limparTextoOperacao,mensagemErroOperacao,type ClienteOperacao} from './operacao-api';

/** Reduz a foto no navegador: 1.200 px de largura bastam para tela de alta definição. */
async function reduzirImagem(arquivo:File):Promise<string>{
 const bitmap=await createImageBitmap(arquivo),escala=Math.min(1,1200/bitmap.width),tela=document.createElement('canvas');
 tela.width=Math.round(bitmap.width*escala);tela.height=Math.round(bitmap.height*escala);
 const ctx=tela.getContext('2d');if(!ctx)throw Error('IMAGEM');
 ctx.fillStyle='#fff';ctx.fillRect(0,0,tela.width,tela.height);ctx.drawImage(bitmap,0,0,tela.width,tela.height);bitmap.close();
 for(const q of [.85,.7,.55,.4]){const url=tela.toDataURL('image/jpeg',q);if(url.length*.75<=LIMITE_IMAGEM_EMAIL)return url;}
 throw Error('IMAGEM');
}
const CONTAGEM_ASSUNTO=50;

export default function DisparosEmailEditor({cliente,conteudo:c,mudar,produtos,pode}:{cliente:ClienteOperacao;conteudo:ConteudoEmail;mudar:(m:Partial<ConteudoEmail>)=>void;produtos:ProdutoEmail[];pode:boolean}){
 const [erro,setErro]=useState(''),[subindo,setSubindo]=useState(false),texto=useRef<HTMLTextAreaElement>(null);
 async function foto(a:File|undefined){
  if(!a)return;setErro('');
  if(!/^image\/(jpeg|png|webp)$/.test(a.type)||a.size>20*1024*1024){setErro('Escolha uma foto JPG, PNG ou WebP de até 20 MB.');return;}
  setSubindo(true);
  try{let reduzida:string;try{reduzida=await reduzirImagem(a);}catch{setErro('Não consegui preparar esta foto. Tente outra.');return;}mudar({imagem:await cliente.enviarFotoEmail(reduzida)});}catch(e){setErro(mensagemErroOperacao(e));}finally{setSubindo(false);}
 }
 function inserirNome(){const t=texto.current,i=t?.selectionStart??c.texto.length,f=t?.selectionEnd??i;mudar({texto:(c.texto.slice(0,i)+'{{nome}}'+c.texto.slice(f)).slice(0,4000)});t?.focus();}
 const alternar=(p:ProdutoEmail)=>mudar({produtos:c.produtos.some(x=>x.id===p.id)?c.produtos.filter(x=>x.id!==p.id):[...c.produtos,p].slice(0,LIMITE_PRODUTOS_EMAIL)});
 const linha=(campo:'assunto'|'previa'|'titulo'|'botaoTexto'|'imagemDescricao',rotulo:string,max:number,ajuda='',exemplo='')=><div className="disparos-campo"><label className="rotulo" htmlFor={'email-'+campo}>{rotulo}</label><input id={'email-'+campo} className="field" maxLength={max} placeholder={exemplo} value={c[campo]} disabled={!pode} onChange={e=>mudar({[campo]:limparTextoOperacao(e.target.value,max)})}/>{ajuda&&<p className="disparos-ajuda">{ajuda}</p>}</div>;
 const gritando=c.assunto.length>8&&c.assunto===c.assunto.toLocaleUpperCase('pt-BR')&&/\p{L}/u.test(c.assunto);
 return <>
  <fieldset className="disparos-campo"><legend>Modelo</legend><div className="disparos-opcoes">{(Object.keys(MODELOS_EMAIL) as ModeloEmail[]).map(m=><label key={m} className="disparos-opcao"><input type="radio" name="modelo-email" checked={c.modelo===m} disabled={!pode} onChange={()=>mudar({modelo:m})}/><span>{MODELOS_EMAIL[m].nome}<small>{MODELOS_EMAIL[m].ajuda}</small></span></label>)}</div></fieldset>
  {linha('assunto','Assunto',120,`${c.assunto.length} caracteres. No celular aparecem cerca de ${CONTAGEM_ASSUNTO}.`,'Sua mesa de verão está pronta')}
  {gritando&&<div className="disparos-faixa disparos-tinta-aviso"><TriangleAlert size={16} aria-hidden="true"/><span>Assunto todo em maiúsculas parece spam. Prefira escrever normalmente.</span></div>}
  {linha('previa','Frase de apoio',150,'Aparece ao lado do assunto na caixa de entrada.')}
  {c.modelo==='destaque'&&<div className="disparos-campo"><span className="rotulo">Foto</span>
   {c.imagem?<div className="disparos-foto"><img src={c.imagem} alt=""/><span>Foto pronta</span><button type="button" className="btn" disabled={!pode} aria-label="Remover foto" onClick={()=>mudar({imagem:null})}><X size={15} aria-hidden="true"/></button></div>
    :<label className={'disparos-arquivo'+(!pode||subindo?' desligado':'')}><ImagePlus size={22} aria-hidden="true"/><b>{subindo?'Guardando a foto…':'Escolher foto'}</b><span>deitada, a partir de 1.200 px de largura</span><input type="file" accept="image/jpeg,image/png,image/webp" disabled={!pode||subindo} aria-label="Foto do e-mail" onChange={e=>{void foto(e.target.files?.[0]);e.target.value='';}}/></label>}
   {erro&&<p className="disparos-falha" role="alert" style={{margin:0}}>{erro}</p>}
  </div>}
  {c.modelo==='destaque'&&linha('imagemDescricao','Descrição da foto',150,'Aparece quando o e-mail abre sem imagens.')}
  {linha('titulo','Título',120)}
  <div className="disparos-campo"><div className="disparos-faixa-linha"><label className="rotulo" htmlFor="email-texto">Texto</label><span className="flex-spacer" style={{flex:1}}/><button type="button" className="disparos-chip" disabled={!pode} onClick={inserirNome}>Inserir primeiro nome</button></div><textarea ref={texto} id="email-texto" className="field" rows={8} maxLength={4000} value={c.texto} disabled={!pode} onChange={e=>mudar({texto:e.target.value.replace(/\r/g,'').replace(/\t/g,' ')})}/><p className="disparos-ajuda">Deixe uma linha em branco para separar parágrafos.</p></div>
  {c.modelo==='produtos'&&<fieldset className="disparos-campo"><legend>Produtos ({c.produtos.length} de {LIMITE_PRODUTOS_EMAIL})</legend>{!produtos.length&&<p className="disparos-ajuda">Não consegui ler os produtos do site agora. Abra a central de novo em alguns minutos.</p>}<div className="disparos-produtos">{produtos.map(p=>{const marcado=c.produtos.some(x=>x.id===p.id);return <label key={p.id} className="disparos-opcao"><input type="checkbox" checked={marcado} disabled={!pode||!marcado&&c.produtos.length>=LIMITE_PRODUTOS_EMAIL} onChange={()=>alternar(p)}/><span>{p.nome}<small>{p.preco}</small></span></label>;})}</div></fieldset>}
  <div className="disparos-botao-email">{linha('botaoTexto','Texto do botão',40)}<div className="disparos-campo"><label className="rotulo" htmlFor="email-link">Link do botão</label><input id="email-link" className="field" type="url" maxLength={500} placeholder="https://" value={c.botaoLink} disabled={!pode} onChange={e=>mudar({botaoLink:e.target.value.trim()})}/></div></div>
  <p className="disparos-ajuda">Os links já saem marcados para o pedido no site contar para esta campanha. O descadastro entra sozinho no rodapé.</p>
 </>;
}
