import {useState} from 'react';
import {Monitor,Smartphone} from 'lucide-react';
import {comNomeEmail,htmlEmail,type ConteudoEmail,type RemetenteEmail} from '../../src/lib/atendimento/operacao-disparos-email';

/** Prévia com o mesmo HTML do envio, num quadro isolado: sem scripts e sem abrir links. */
export default function DisparosEmailPrevia({conteudo,campanha,remetente}:{conteudo:ConteudoEmail;campanha:string;remetente:RemetenteEmail}){
 const [tela,setTela]=useState<'celular'|'computador'>('celular'),[comNome,setComNome]=useState(true);
 const nome=comNome?'Marina':'',html=htmlEmail(conteudo,{nome,campanha,descadastro:'#'});
 return <section className="panel disparos-previa" aria-label="Prévia do e-mail">
  <div className="disparos-cabeca"><h3>Como o cliente vê</h3><span className="flex-spacer"/><div className="disparos-segmento" role="group" aria-label="Tela da prévia"><button type="button" aria-pressed={tela==='celular'} onClick={()=>setTela('celular')}><Smartphone size={13} aria-hidden="true"/> Celular</button><button type="button" aria-pressed={tela==='computador'} onClick={()=>setTela('computador')}><Monitor size={13} aria-hidden="true"/> Computador</button></div></div>
  <div className="disparos-caixa"><span className="avatar" aria-hidden="true">G</span><span><strong>{remetente.nome}</strong><b>{comNomeEmail(conteudo.assunto,nome)||'Sem assunto'}</b><small>{comNomeEmail(conteudo.previa,nome)||'O começo do texto aparece aqui'}</small></span></div>
  <div className={'disparos-quadro '+tela}><iframe title="E-mail como o cliente recebe" sandbox="" srcDoc={html}/></div>
  <label className="disparos-marcar"><input type="checkbox" checked={!comNome} onChange={e=>setComNome(!e.target.checked)}/>Ver como fica para quem está sem nome na lista</label>
 </section>;
}
