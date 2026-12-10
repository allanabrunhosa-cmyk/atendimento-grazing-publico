import 'server-only';
import {ROTULOS_VETO} from './vetos-rotulos';
import {createHash} from 'node:crypto';
import type {PoolClient} from 'pg';
import type {RepositorioOperacaoPg} from './operacao-repositorio-pg';
import type {IdentidadeOperacao} from './operacao-tipos';
import type {IntencaoOperacao} from './operacao-envio';
import {CONTEUDO_COMERCIAL_MUTAVEL,type FonteIA,type TarefaIA,type TemaIA} from './ia-orquestrador';
import {possuiDadosPessoais,type CategoriaConhecimento} from './duvidas-aprendizagem';
import {modeloTextoSuportadoOperacao,variaveisModeloOperacao} from './operacao-modelos';
import {abrirChamadoTx,destinoInternoTx,linhaVariavelChamado,mesmoTelefone,modeloAprovadoTx,tabelasChamadosTx,telefoneChamadoValido} from './operacao-chamado-humano';

/** Dúvidas para o consultor: quando a Donatella precisa de apoio, ela primeiro
 * pergunta ao celular cadastrado no painel. A resposta vira fonte só daquela
 * conversa e a tarefa volta à fila para ela responder ao cliente. Depois ela
 * propõe guardar a resposta como conhecimento (1 guarda, 2 não guarda, ou o
 * texto corrigido). Sem resposta no prazo, o chamado ao plantão abre. */
export const CHAVE_CONFIGURACAO_DUVIDAS='duvidas_consultor';
/** Motivos que vão direto ao plantão quando o grupo está marcado no painel. */
export const GRUPOS_DIRETO_EQUIPE={humano:['HUMANO_SOLICITADO'],venda:['PEDIDO_CORPORATIVO','ORCAMENTO','DIFICULDADE_NO_SITE'],revisao:['REVISAO_HUMANA_OBRIGATORIA'],midia:['MIDIA_SEM_EVIDENCIA_CONFIAVEL']} as const;
export type GrupoDiretoEquipe=keyof typeof GRUPOS_DIRETO_EQUIPE;
const GRUPOS=Object.keys(GRUPOS_DIRETO_EQUIPE) as GrupoDiretoEquipe[];
/** Quem salvou a configuração: as respostas do celular valem em nome dessa pessoa,
 * com a permissão conferida no HUB a cada ação. */
export type DelegacaoConsultor={usuarioId:string;nome:string;perfilId:string;sessaoVersao:number};
export type EntradaDuvidas={habilitado:boolean;telefone:string;modeloNome:string;esperaMin:number;diretoEquipe:GrupoDiretoEquipe[]};
export type ConfiguracaoDuvidas=EntradaDuvidas&{delegacao:DelegacaoConsultor|null};
export const ESPERA_DUVIDA_MIN={minimo:5,maximo:30,padrao:10} as const;
export const CONFIGURACAO_DUVIDAS_PADRAO:ConfiguracaoDuvidas={habilitado:false,telefone:'',modeloNome:'',esperaMin:ESPERA_DUVIDA_MIN.padrao,diretoEquipe:['revisao'],delegacao:null};
/** A resposta do consultor vale como fonte da conversa por 24 horas. */
export const VALIDADE_RESPOSTA_CONSULTOR_MS=24*3600000;
/** Conhecimento guardado pelo consultor vale seis meses; muda-se na tela Conhecimento. */
export const VALIDADE_CONHECIMENTO_CONSULTOR_MS=183*86400000;
const ABERTAS=['aguardando_envio','enviada','respondida','retomada','equipe'] as const;

const nomeModeloValido=(s:string)=>/^[a-z0-9_]{1,180}$/.test(s);
const idTexto=(s:unknown,max=128):s is string=>typeof s==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.:@/-]*$/.test(s)&&s.length<=max;
function canonico(v:unknown):unknown{if(Array.isArray(v))return v.map(canonico);if(v&&typeof v==='object')return Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonico((v as Record<string,unknown>)[k])]));return v;}
const hash=(v:unknown)=>createHash('sha256').update(JSON.stringify(canonico(v))).digest('hex');
function idEstavel(s:string){const h=hash(s);return `${h.slice(0,8)}-${h.slice(8,12)}-4${h.slice(13,16)}-a${h.slice(17,20)}-${h.slice(20,32)}`;}
/** Só o que decide se uma mensagem já enfileirada ainda pode sair. */
const hashEnvio=(c:ConfiguracaoDuvidas)=>hash({habilitado:c.habilitado,telefone:c.telefone,modeloNome:c.modeloNome});

/** Lê a configuração salva sem confiar no formato; o que faltar fica no padrão. */
export function lerConfiguracaoDuvidas(v:unknown):ConfiguracaoDuvidas{
 const o=v&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:{};
 const d=o.delegacao&&typeof o.delegacao==='object'&&!Array.isArray(o.delegacao)?o.delegacao as Record<string,unknown>:null;
 const espera=typeof o.esperaMin==='number'&&Number.isSafeInteger(o.esperaMin)&&o.esperaMin>=ESPERA_DUVIDA_MIN.minimo&&o.esperaMin<=ESPERA_DUVIDA_MIN.maximo?o.esperaMin:ESPERA_DUVIDA_MIN.padrao;
 const grupos=Array.isArray(o.diretoEquipe)?GRUPOS.filter(g=>(o.diretoEquipe as unknown[]).includes(g)):CONFIGURACAO_DUVIDAS_PADRAO.diretoEquipe;
 const delegacao=d&&idTexto(d.usuarioId)&&idTexto(d.perfilId)&&typeof d.nome==='string'&&d.nome.length<=200&&typeof d.sessaoVersao==='number'&&Number.isSafeInteger(d.sessaoVersao)&&d.sessaoVersao>0?{usuarioId:d.usuarioId,nome:d.nome,perfilId:d.perfilId,sessaoVersao:d.sessaoVersao}:null;
 return {habilitado:o.habilitado===true,telefone:typeof o.telefone==='string'&&telefoneChamadoValido(o.telefone)?o.telefone:'',modeloNome:typeof o.modeloNome==='string'&&nomeModeloValido(o.modeloNome)?o.modeloNome:'',esperaMin:espera,diretoEquipe:grupos,delegacao};
}
/** O painel envia exatamente estes campos. Ligar exige celular e template. */
export function validarEntradaDuvidas(v:unknown):asserts v is EntradaDuvidas{
 const o=v&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:null;
 if(!o||Object.keys(o).sort().join()!=='diretoEquipe,esperaMin,habilitado,modeloNome,telefone'||typeof o.habilitado!=='boolean'||typeof o.telefone!=='string'||o.telefone!==''&&!telefoneChamadoValido(o.telefone)||typeof o.modeloNome!=='string'||o.modeloNome!==''&&!nomeModeloValido(o.modeloNome))throw Error('OPERACAO_DUVIDAS_INVALIDO');
 if(typeof o.esperaMin!=='number'||!Number.isSafeInteger(o.esperaMin)||o.esperaMin<ESPERA_DUVIDA_MIN.minimo||o.esperaMin>ESPERA_DUVIDA_MIN.maximo)throw Error('OPERACAO_DUVIDAS_INVALIDO');
 if(!Array.isArray(o.diretoEquipe)||o.diretoEquipe.length>GRUPOS.length||new Set(o.diretoEquipe).size!==o.diretoEquipe.length||o.diretoEquipe.some(g=>!GRUPOS.includes(g as GrupoDiretoEquipe)))throw Error('OPERACAO_DUVIDAS_INVALIDO');
 if(o.habilitado&&(!o.telefone||!o.modeloNome))throw Error('OPERACAO_DUVIDAS_INCOMPLETO_INVALIDO');
}
export const configuracaoDuvidasPronta=(c:ConfiguracaoDuvidas)=>c.habilitado&&telefoneChamadoValido(c.telefone)&&nomeModeloValido(c.modeloNome)&&!!c.delegacao;
export const vaiDiretoEquipe=(c:ConfiguracaoDuvidas,motivo:string)=>c.diretoEquipe.some(g=>(GRUPOS_DIRETO_EQUIPE[g] as readonly string[]).includes(motivo));
/** Identidade de quem delegou, para a permissão ser conferida no HUB. */
export const identidadeDelegada=(d:DelegacaoConsultor):IdentidadeOperacao=>({id:d.usuarioId,nome:d.nome,perfilId:d.perfilId,sessaoVersao:d.sessaoVersao,permissoes:[],tipo:'usuario'});

const FALTOU:Record<string,string>={SEM_FONTE_VIGENTE:'Não achei essa informação na base',PROVEDOR_SOLICITOU_APOIO:'Não tive segurança para responder',RESPOSTA_SEM_FUNDAMENTO:'Minha resposta não tinha base suficiente',RESPOSTA_REDIGIDA_SEM_FUNDAMENTO:'Minha resposta não tinha base suficiente',FONTES_CONFLITANTES:'Achei informações em conflito',HUMANO_SOLICITADO:'O cliente pediu um atendente',PEDIDO_CORPORATIVO:'Pedido corporativo',ORCAMENTO:'Pedido de orçamento',DIFICULDADE_NO_SITE:'O cliente não consegue pedir pelo site',MIDIA_SEM_EVIDENCIA_CONFIAVEL:'Ele mandou áudio ou imagem que não consegui ler; veja no painel',REVISAO_HUMANA_OBRIGATORIA:'Assunto que precisa de revisão humana',PROVEDOR_OU_LIMITE_INDISPONIVEL:'A IA ficou fora do ar ou o limite de gasto do dia acabou'};
export function rotuloFaltouDuvida(motivo:string){const veto=ROTULOS_VETO[motivo];if(veto)return `Minha resposta quebrava uma regra da Grazing (${veto.charAt(0).toLocaleLowerCase('pt-BR')+veto.slice(1)})`;return FALTOU[motivo]??(motivo.includes('INDISPONIVEL')?'Uma consulta (catálogo ou pedido) ficou fora do ar':'Não consegui responder com segurança');}
/** O template aprovado pode ter zero ou três variáveis (cliente, pergunta e o que faltou). */
export function variaveisPerguntaDuvida(componentes:unknown,p:{cliente:string;pergunta:string;motivo:string}):string[]|null{
 if(!modeloTextoSuportadoOperacao(componentes))return null;
 const n=variaveisModeloOperacao(componentes).length;
 if(n===0)return [];
 if(n!==3)return null;
 return [linhaVariavelChamado(p.cliente||'Cliente sem nome',120),linhaVariavelChamado(`“${linhaVariavelChamado(p.pergunta,280)}”`,300),linhaVariavelChamado(rotuloFaltouDuvida(p.motivo),200)];
}

export type RespostaConsultor={tipo:'equipe'|'assumo'|'guardar'|'nao_guardar'}|{tipo:'texto';texto:string};
/** Palavras curtas têm sentido próprio; o resto é a resposta em si. */
export function interpretarRespostaConsultor(texto:string):RespostaConsultor{
 const t=texto.trim(),n=t.normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase().replace(/[\s.!]+$/u,'').replace(/\s+/g,' ');
 if(/^(equipe|plantao|chama a equipe|chame a equipe|passa para a equipe|passa pra equipe)$/.test(n))return {tipo:'equipe'};
 if(/^(assumo|eu assumo|deixa comigo|vou assumir)$/.test(n))return {tipo:'assumo'};
 if(n==='1')return {tipo:'guardar'};
 if(n==='2')return {tipo:'nao_guardar'};
 return {tipo:'texto',texto:t};
}

export type PropostaConhecimento={estado:'aguardando'|'enviada'|'guardar'|'corrigida'|'nao_guardar'|'guardada'|'nao_guardada'|'falhou'|'expirada';pergunta:string;resposta:string;categoria:CategoriaConhecimento;candidatoId?:string}|{estado:'so_conversa';motivo:'comercial'|'dados_pessoais'|'caso_especifico'|'curta'};
const TEMAS_COMERCIAIS:readonly TemaIA[]=['preco','estoque','frete','agenda','pedido'];
/** O que pode virar conhecimento oficial. Preço, frete, agenda, estoque e pedido
 * mudam com frequência e vêm das ferramentas: valem só para a conversa. */
export function propostaConhecimento(p:{tema:TemaIA;pergunta:string;resposta:string}):PropostaConhecimento{
 const pergunta=linhaVariavelChamado(p.pergunta,300),resposta=p.resposta.trim();
 if(TEMAS_COMERCIAIS.includes(p.tema)||CONTEUDO_COMERCIAL_MUTAVEL.test(pergunta+' '+resposta))return {estado:'so_conversa',motivo:'comercial'};
 if(p.tema==='excecao')return {estado:'so_conversa',motivo:'caso_especifico'};
 if(possuiDadosPessoais(pergunta+' '+resposta))return {estado:'so_conversa',motivo:'dados_pessoais'};
 if(resposta.length<8||/^(sim|não|nao|ok|certo|pode|confirmado)[.!]?$/i.test(resposta))return {estado:'so_conversa',motivo:'curta'};
 const categoria:CategoriaConhecimento=p.tema==='produto'?'produto':p.tema==='alergia'?'seguranca_alimentar':'procedimento';
 return {estado:'aguardando',pergunta,resposta:linhaTexto(`Pergunta de cliente: “${pergunta}”. Resposta da Grazing: ${resposta}`,1500),categoria};
}
const linhaTexto=(s:string,max:number)=>{const t=s.replace(/[ \t]+/g,' ').trim();return t.length>max?t.slice(0,max-1).trimEnd()+'…':t;};
const MOTIVO_SO_CONVERSA:Record<Extract<PropostaConhecimento,{estado:'so_conversa'}>['motivo'],string>={comercial:'Como envolve preço, frete, prazo, agenda ou pedido, que mudam com frequência',dados_pessoais:'Como a resposta tem dados pessoais',caso_especifico:'Como é um caso específico deste cliente',curta:'Como a resposta foi curta demais para servir a outros clientes'};
export const TEXTOS_CONSULTOR={
 proposta:(cliente:string,resposta:string)=>`Respondi ${cliente} com a sua informação. Quer que eu guarde isto para os próximos clientes?\n\n«${resposta}»\n\nResponda 1 para guardar, 2 para não guardar, ou mande o texto do jeito que deve ficar.`,
 soConversa:(cliente:string,motivo:Extract<PropostaConhecimento,{estado:'so_conversa'}>['motivo'])=>`Respondi ${cliente} com a sua informação. ${MOTIVO_SO_CONVERSA[motivo]}, ela valeu só para esta conversa.`,
 ambigua:'Tenho mais de uma mensagem esperando resposta. Responda em cima da mensagem certa para eu saber a qual se refere.',
 midia:'Ainda não consigo ouvir áudio nem ver imagem por aqui. Responda por texto, por favor.',
 tardia:'Essa conversa já foi assumida no painel, então não usei a sua resposta.',
 jaRespondida:'Essa dúvida já foi respondida antes; mantive a primeira resposta.',
 equipe:'Combinado. Chamei o plantão da equipe para essa conversa.',
 assumo:'Combinado. Não vou responder essa conversa; ela fica esperando você no painel.',
 janela:(cliente:string)=>`${cliente} está há mais de 24 horas sem escrever, e o WhatsApp não deixa eu responder agora. Passei a conversa para o plantão da equipe.`,
 retomadaFalhou:(cliente:string)=>`Não consegui responder ${cliente} com a sua informação. Chamei o plantão da equipe para essa conversa.`,
 guardado:'Guardei. Vale para os próximos clientes por 6 meses; dá para mudar na tela Conhecimento do painel.',
 naoGuardado:'Combinado, não guardei.',
 naoGuardou:(motivo:string)=>`Não consegui guardar: ${motivo}.`,
 correcaoCurta:'Não entendi. Responda 1 para guardar, 2 para não guardar, ou mande o texto completo do jeito que deve ficar.',
} as const;
const primeiroNome=(nome:string)=>linhaVariavelChamado(nome.trim().split(/\s+/)[0]||'o cliente',60);

export async function tabelasDuvidasTx(tx:PoolClient){return (await tx.query<{existe:boolean}>("SELECT to_regclass('atendimento_operacao.duvida_consultor') IS NOT NULL AND to_regclass('atendimento_operacao.duvida_consultor_mensagem') IS NOT NULL existe")).rows[0]?.existe===true;}
export async function configuracaoDuvidasTx(tx:PoolClient,lock=false){
 const r=(await tx.query<{conteudo:unknown;versao:string}>(`SELECT conteudo,versao FROM atendimento_operacao.configuracao WHERE chave=$1${lock?' FOR SHARE':''}`,[CHAVE_CONFIGURACAO_DUVIDAS])).rows[0];
 return {configuracao:lerConfiguracaoDuvidas(r?.conteudo),versao:Number(r?.versao??0)};
}
async function avisoTx(tx:PoolClient,empresaId:string,texto:string,p:{duvidaId?:string|null;origemMensagemId?:string|null}){
 await tx.query("INSERT INTO atendimento_operacao.duvida_consultor_mensagem(id,empresa_id,duvida_id,tipo,texto,estado,origem_mensagem_id) VALUES(gen_random_uuid(),$1,$2,'aviso',$3,'pendente',$4)",[empresaId,p.duvidaId??null,texto,p.origemMensagemId??null]);
}

/** Registra a dúvida no lugar do chamado, quando a configuração está pronta e o
 * motivo não vai direto à equipe. Uma dúvida aberta na conversa cobre as novas. */
export async function registrarDuvidaTx(tx:PoolClient,t:TarefaIA,casoId:string,motivo:string):Promise<{id:string;nova:boolean}|null>{
 if(!await tabelasDuvidasTx(tx))return null;
 const {configuracao:cfg}=await configuracaoDuvidasTx(tx,true);
 if(!configuracaoDuvidasPronta(cfg)||vaiDiretoEquipe(cfg,motivo))return null;
 const aberta=(await tx.query<{id:string}>(`SELECT id FROM atendimento_operacao.duvida_consultor WHERE conversa_id=$1 AND estado=ANY($2::text[]) AND criada_em>now()-interval '24 hours' ORDER BY criada_em DESC LIMIT 1`,[t.conversaId,ABERTAS])).rows[0];
 if(aberta)return {id:aberta.id,nova:false};
 const sigla=/^[A-Z_]{1,100}$/.test(motivo)?motivo:'FONTE_INSUFICIENTE';
 const r=await tx.query<{id:string}>('INSERT INTO atendimento_operacao.duvida_consultor(id,empresa_id,caso_id,conversa_id,tarefa_id,motivo) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING RETURNING id',[idEstavel('duvida-consultor:'+t.empresaId+':'+casoId),t.empresaId,casoId,t.conversaId,t.id,sigla]);
 return r.rows[0]?{id:r.rows[0].id,nova:true}:null;
}
/** A retomada não conseguiu responder: o chamado abre direto, sem voltar a perguntar. */
export async function retomadaSemRespostaTx(tx:PoolClient,t:TarefaIA,casoId:string,motivo:string){
 const chamado=await abrirChamadoTx(tx,t,casoId,motivo);
 if(t.retomada&&await tabelasDuvidasTx(tx)){
  const d=(await tx.query<{id:string;nome:string}>("UPDATE atendimento_operacao.duvida_consultor d SET estado='equipe',chamado_em=now(),atualizada_em=now() FROM atendimento_operacao.conversa v JOIN atendimento_operacao.contato c ON c.id=v.contato_id WHERE d.id=$1 AND v.id=d.conversa_id AND d.estado='retomada' RETURNING d.id,c.nome",[t.retomada.duvidaId])).rows[0];
  if(d)await avisoTx(tx,t.empresaId,TEXTOS_CONSULTOR.retomadaFalhou(primeiroNome(d.nome)),{duvidaId:d.id});
 }
 return chamado;
}

type LinhaAberta={id:string;estado:string;conversa_id:string;conversa_estado:string;resposta_texto:string|null;proposta:PropostaConhecimento|null};
/** Na recepção, dentro do commit da mensagem: casa a mensagem do celular do
 * consultor com a dúvida ou a proposta certa. Nunca derruba a recepção. */
export async function receberMensagemConsultorTx(tx:PoolClient,m:{empresaId:string;conversaId:string;mensagemId:string;tipo:string;conteudo:string}){
 await tx.query('SAVEPOINT duvida_consultor');
 try{const r=await receberTx(tx,m);await tx.query('RELEASE SAVEPOINT duvida_consultor');return r;}
 catch{await tx.query('ROLLBACK TO SAVEPOINT duvida_consultor');await tx.query('RELEASE SAVEPOINT duvida_consultor');return {estado:'falhou'} as const;}
}
async function receberTx(tx:PoolClient,m:{empresaId:string;conversaId:string;mensagemId:string;tipo:string;conteudo:string}){
 if(!await tabelasDuvidasTx(tx))return {estado:'ignorada'} as const;
 const {configuracao:cfg}=await configuracaoDuvidasTx(tx);
 if(!cfg.habilitado||!cfg.telefone)return {estado:'ignorada'} as const;
 // A citação pode vir sem citada_id quando a resposta chega por outro contato (o celular
 // sem o nono dígito): aí vale o wamid citado, guardado nos metadados.
 const v=(await tx.query<{telefone:string;autor:string;citada_id:string|null}>("SELECT ct.telefone,m.autor,coalesce(m.citada_id,(SELECT q.id FROM atendimento_operacao.mensagem q WHERE q.wamid=m.metadados->>'citadaWamid' ORDER BY q.criada_em DESC LIMIT 1)) citada_id FROM atendimento_operacao.mensagem m JOIN atendimento_operacao.conversa c ON c.id=m.conversa_id JOIN atendimento_operacao.contato ct ON ct.id=c.contato_id WHERE m.id=$1 AND c.id=$2",[m.mensagemId,m.conversaId])).rows[0];
 if(!v||v.autor!=='cliente'||!mesmoTelefone(v.telefone,cfg.telefone))return {estado:'ignorada'} as const;
 await tx.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['duvidas-consultor:'+m.empresaId]);
 const selecionar=`SELECT d.id,d.estado,d.conversa_id,v.estado conversa_estado,d.resposta_texto,d.proposta FROM atendimento_operacao.duvida_consultor d JOIN atendimento_operacao.conversa v ON v.id=d.conversa_id`;
 const citado=v.citada_id?(await tx.query<LinhaAberta&{tipo:'pergunta'|'proposta'}>(`SELECT x.tipo,d.id,d.estado,d.conversa_id,v.estado conversa_estado,d.resposta_texto,d.proposta FROM atendimento_operacao.duvida_consultor_mensagem x JOIN atendimento_operacao.duvida_consultor d ON d.id=x.duvida_id JOIN atendimento_operacao.conversa v ON v.id=d.conversa_id WHERE x.mensagem_id=$1 AND x.empresa_id=$2 AND x.tipo IN ('pergunta','proposta')`,[v.citada_id,m.empresaId])).rows[0]:undefined;
 const perguntas=(await tx.query<LinhaAberta>(`${selecionar} WHERE d.empresa_id=$1 AND d.estado IN ('enviada','equipe') AND d.resposta_texto IS NULL AND d.criada_em>now()-interval '24 hours' AND EXISTS(SELECT 1 FROM atendimento_operacao.duvida_consultor_mensagem x WHERE x.duvida_id=d.id AND x.tipo='pergunta' AND x.estado='enfileirada') ORDER BY d.criada_em`,[m.empresaId])).rows;
 const propostas=(await tx.query<LinhaAberta>(`${selecionar} WHERE d.empresa_id=$1 AND d.proposta->>'estado'='enviada' AND d.atualizada_em>now()-interval '24 hours' ORDER BY d.atualizada_em`,[m.empresaId])).rows;
 if(m.tipo!=='text'){
  if(perguntas.length||propostas.length)await avisoTx(tx,m.empresaId,TEXTOS_CONSULTOR.midia,{origemMensagemId:m.mensagemId});
  return {estado:'midia'} as const;
 }
 const acao=interpretarRespostaConsultor(m.conteudo);
 if(!acao||acao.tipo==='texto'&&!acao.texto)return {estado:'ignorada'} as const;
 const ambigua=async()=>{await avisoTx(tx,m.empresaId,TEXTOS_CONSULTOR.ambigua,{origemMensagemId:m.mensagemId});return {estado:'ambigua'} as const;};
 if(citado)return citado.tipo==='pergunta'?responderDuvidaTx(tx,m,citado,acao):decidirPropostaTx(tx,m,citado,acao);
 if(acao.tipo==='guardar'||acao.tipo==='nao_guardar'){
  if(propostas.length===1)return decidirPropostaTx(tx,m,propostas[0],acao);
  if(propostas.length>1||perguntas.length)return ambigua();
  return {estado:'ignorada'} as const;
 }
 if(perguntas.length===1)return responderDuvidaTx(tx,m,perguntas[0],acao);
 if(perguntas.length>1)return ambigua();
 if(propostas.length===1&&acao.tipo==='texto')return decidirPropostaTx(tx,m,propostas[0],acao);
 if(propostas.length>1)return ambigua();
 return {estado:'ignorada'} as const;
}
async function responderDuvidaTx(tx:PoolClient,m:{empresaId:string;mensagemId:string;conteudo:string},d:LinhaAberta,acao:RespostaConsultor){
 const aviso=(texto:string)=>avisoTx(tx,m.empresaId,texto,{duvidaId:d.id,origemMensagemId:m.mensagemId});
 if(d.resposta_texto!==null||['respondida','retomada','concluida'].includes(d.estado)){await aviso(TEXTOS_CONSULTOR.jaRespondida);return {estado:'ja_respondida'} as const;}
 if(!['enviada','equipe'].includes(d.estado)){if(d.estado==='encerrada')await aviso(TEXTOS_CONSULTOR.tardia);return {estado:'fechada'} as const;}
 if(d.conversa_estado!=='ia'){
  await tx.query("UPDATE atendimento_operacao.duvida_consultor SET estado='encerrada',atualizada_em=now() WHERE id=$1",[d.id]);await aviso(TEXTOS_CONSULTOR.tardia);return {estado:'tardia'} as const;
 }
 if(acao.tipo==='equipe'){
  if(d.estado==='enviada')await tx.query("UPDATE atendimento_operacao.duvida_consultor SET estado='equipe',atualizada_em=now() WHERE id=$1",[d.id]);
  await aviso(TEXTOS_CONSULTOR.equipe);return {estado:'equipe'} as const;
 }
 if(acao.tipo==='assumo'){
  await tx.query("UPDATE atendimento_operacao.duvida_consultor SET estado='assumo',atualizada_em=now() WHERE id=$1",[d.id]);await aviso(TEXTOS_CONSULTOR.assumo);return {estado:'assumo'} as const;
 }
 const texto=(acao.tipo==='texto'?acao.texto:m.conteudo.trim()).slice(0,4000);
 await tx.query("UPDATE atendimento_operacao.duvida_consultor SET estado='respondida',resposta_mensagem_id=$2,resposta_texto=$3,respondida_em=now(),atualizada_em=now() WHERE id=$1",[d.id,m.mensagemId,texto]);
 return {estado:'respondida',duvidaId:d.id} as const;
}
async function decidirPropostaTx(tx:PoolClient,m:{empresaId:string;mensagemId:string},d:LinhaAberta,acao:RespostaConsultor){
 const p=d.proposta;if(!p||p.estado!=='enviada')return {estado:'ignorada'} as const;
 if(acao.tipo==='equipe'||acao.tipo==='assumo'||acao.tipo==='texto'&&acao.texto.length<8){await avisoTx(tx,m.empresaId,TEXTOS_CONSULTOR.correcaoCurta,{duvidaId:d.id,origemMensagemId:m.mensagemId});return {estado:'correcao_curta'} as const;}
 const nova:PropostaConhecimento=acao.tipo==='nao_guardar'?{...p,estado:'nao_guardar'}:acao.tipo==='texto'?{...p,estado:'corrigida',resposta:linhaTexto(acao.texto,1500)}:{...p,estado:'guardar'};
 await tx.query('UPDATE atendimento_operacao.duvida_consultor SET proposta=$2::jsonb,atualizada_em=now() WHERE id=$1',[d.id,JSON.stringify(nova)]);
 return {estado:'proposta_decidida',duvidaId:d.id} as const;
}

export type PortasDuvidas={
 repo:RepositorioOperacaoPg;i:IdentidadeOperacao;empresaId:string;
 /** Grava a resposta no caso de apoio, em nome de quem delegou. Falhar não impede a retomada. */
 registrarResposta:(d:{delegacao:DelegacaoConsultor;casoId:string;mensagemId:string;texto:string})=>Promise<void>;
 /** Sugere e aprova o conhecimento em nome de quem delegou; a permissão é conferida no HUB. */
 guardarConhecimento:(d:{delegacao:DelegacaoConsultor;casoId:string;pergunta:string;resposta:string;categoria:CategoriaConhecimento})=>Promise<{ok:true;candidatoId:string}|{ok:false;motivo:string}>;
 retomar:(tx:PoolClient,d:{empresaId:string;tarefaId:string;duvidaId:string;casoId:string})=>Promise<TarefaIA|null>;
};
export type ResultadoDuvidas={estado:'duvidas_desarmadas'|'sem_duvida'}|{estado:'duvida_mensagem_enfileirada';intencaoId:string;tipo:'pergunta'|'proposta'|'aviso'}|{estado:'duvida_chamado_aberto'|'duvida_retomada'|'duvida_concluida'|'duvida_conhecimento'|'duvida_encerrada';duvidaId:string};
type LinhaDuvida={id:string;empresa_id:string;caso_id:string;conversa_id:string;tarefa_id:string;motivo:string;estado:string;resposta_mensagem_id:string|null;resposta_texto:string|null;proposta:PropostaConhecimento|null;chamado_em:Date|null;criada_em:Date};

/** Uma ação por rodada do worker, na ordem: fechar o que perdeu sentido, mandar
 * mensagens pendentes ao consultor, perguntar, abrir chamados vencidos, retomar
 * respostas, concluir retomadas e guardar o conhecimento decidido. */
export async function processarDuvidas(p:PortasDuvidas):Promise<ResultadoDuvidas>{
 const {repo,i,empresaId}=p;
 type Etapa={r:ResultadoDuvidas;continuar?:true;respondida?:LinhaDuvida;decidida?:LinhaDuvida;delegacao?:DelegacaoConsultor};
 const etapa1=await repo.transacao(async(tx):Promise<Etapa>=>{
  if(!await tabelasDuvidasTx(tx))return {r:{estado:'duvidas_desarmadas'}};
  await tx.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['duvidas-consultor:'+empresaId]);
  const agente=(await tx.query("SELECT conteudo FROM atendimento_operacao.configuracao WHERE chave='agente' FOR SHARE")).rows[0]?.conteudo;
  if(!agente||agente.modo!=='automatico'||!agente.autoridadeAutomatica||!await repo.autorizar(i,'atender',tx))return {r:{estado:'duvidas_desarmadas'}};
  // Fecha dúvidas cuja conversa saiu da IA ou passou de 24 h; expira propostas sem resposta.
  const fechadas=await tx.query(`UPDATE atendimento_operacao.duvida_consultor d SET estado='encerrada',atualizada_em=now() FROM atendimento_operacao.conversa v WHERE v.id=d.conversa_id AND d.empresa_id=$1 AND d.estado=ANY($2::text[]) AND (v.estado<>'ia' OR d.criada_em<=now()-interval '24 hours')`,[empresaId,ABERTAS]);
  await tx.query(`UPDATE atendimento_operacao.duvida_consultor SET proposta=jsonb_set(proposta,'{estado}','"expirada"'),atualizada_em=now() WHERE empresa_id=$1 AND proposta->>'estado' IN ('aguardando','enviada') AND atualizada_em<=now()-interval '24 hours'`,[empresaId]);
  if(fechadas.rowCount)await repo.notificarChat(tx);
  const {configuracao:cfg}=await configuracaoDuvidasTx(tx,true);
  // Desligada a configuração, o que estava esperando o consultor vai para o plantão.
  if(!configuracaoDuvidasPronta(cfg))await tx.query("UPDATE atendimento_operacao.duvida_consultor SET estado='equipe',atualizada_em=now() WHERE empresa_id=$1 AND estado IN ('aguardando_envio','enviada','respondida')",[empresaId]);
  // Resposta dada pela aba Dúvidas do painel: vale como a resposta do consultor. Só a
  // resposta mais nova que a última mudança da dúvida conta, para não repetir a retomada.
  const peloPainel=await tx.query(`UPDATE atendimento_operacao.duvida_consultor d SET estado='respondida',atualizada_em=now() FROM atendimento_apoio.casos c WHERE c.empresa_id=d.empresa_id AND c.id=d.caso_id AND d.empresa_id=$1 AND d.estado IN ('aguardando_envio','enviada','equipe') AND d.resposta_texto IS NULL AND length(c.conteudo->'resposta'->>'texto')>0 AND (c.conteudo->'resposta'->>'recebidaEm')::timestamptz>d.atualizada_em`,[empresaId]);
  if(peloPainel.rowCount)await repo.notificarChat(tx);
  const fixa=async(c:LinhaDuvida)=>(await tx.query<{ficticia:boolean;nome:string;ultima_cliente_em:Date|null;estado:string}>('SELECT v.ficticia,ct.nome,v.ultima_cliente_em,v.estado FROM atendimento_operacao.conversa v JOIN atendimento_operacao.contato ct ON ct.id=v.contato_id WHERE v.id=$1',[c.conversa_id])).rows[0];
  // 1. Mensagens de texto pendentes ao consultor (proposta e avisos).
  if(configuracaoDuvidasPronta(cfg)){
   const pend=(await tx.query<{id:string;duvida_id:string|null;tipo:'proposta'|'aviso';texto:string}>("SELECT id,duvida_id,tipo,texto FROM atendimento_operacao.duvida_consultor_mensagem WHERE empresa_id=$1 AND estado='pendente' AND tipo<>'pergunta' ORDER BY criada_em,id LIMIT 1 FOR UPDATE",[empresaId])).rows[0];
   if(pend){
    const alvo=await destinoInternoTx(repo,tx,i,{telefone:cfg.telefone,nome:'Consultor da Donatella',destinatario:'duvida_consultor',ficticia:repo.modo()!=='operacao',empresaId});
    // Texto livre só dentro da janela de 24 h do consultor; fora dela, descarta.
    if('bloqueio' in alvo||!alvo.ultimaClienteEm||alvo.ultimaClienteEm.getTime()<=Date.now()-86400000){await tx.query("UPDATE atendimento_operacao.duvida_consultor_mensagem SET estado='descartada' WHERE id=$1",[pend.id]);return {r:{estado:'sem_duvida'},continuar:true};}
    const envio=await repo.enfileirarTx(tx,i,{conversaId:alvo.conversaId,versao:alvo.versao,idempotencia:idEstavel('envio-duvida:'+pend.id),tipo:'text',texto:pend.texto},'ia');
    await tx.query("UPDATE atendimento_operacao.duvida_consultor_mensagem SET estado='enfileirada',intencao_id=$2,mensagem_id=$3,config_hash=$4 WHERE id=$1",[pend.id,envio.id,envio.mensagemId,hashEnvio(cfg)]);
    if(pend.tipo==='proposta'&&pend.duvida_id)await tx.query(`UPDATE atendimento_operacao.duvida_consultor SET proposta=jsonb_set(proposta,'{estado}','"enviada"'),atualizada_em=now() WHERE id=$1 AND proposta->>'estado'='aguardando'`,[pend.duvida_id]);
    await repo.auditar(tx,i,pend.id,'duvida_'+pend.tipo+'_enfileirar',1);
    return {r:{estado:'duvida_mensagem_enfileirada',intencaoId:envio.id,tipo:pend.tipo}};
   }
  }
  // 2. Pergunta ao consultor. Sem como perguntar, vai para o plantão na hora.
  const nova=(await tx.query<LinhaDuvida>("SELECT * FROM atendimento_operacao.duvida_consultor WHERE empresa_id=$1 AND estado='aguardando_envio' ORDER BY criada_em,id LIMIT 1 FOR UPDATE",[empresaId])).rows[0];
  if(nova){
   const c=await fixa(nova),t=(await tx.query<{tarefa:TarefaIA}>('SELECT tarefa FROM atendimento_operacao.agente_tarefa WHERE id=$1',[nova.tarefa_id])).rows[0]?.tarefa;
   if(!c||!t||repo.modo()!=='operacao'&&!c.ficticia){await tx.query("UPDATE atendimento_operacao.duvida_consultor SET estado='equipe',atualizada_em=now() WHERE id=$1",[nova.id]);return {r:{estado:'sem_duvida'},continuar:true};}
   const modelo=await modeloAprovadoTx(tx,cfg.modeloNome),variaveis=modelo?variaveisPerguntaDuvida(modelo.componentes,{cliente:c.nome,pergunta:t.pergunta,motivo:nova.motivo}):null;
   const alvo=modelo&&variaveis?await destinoInternoTx(repo,tx,i,{telefone:cfg.telefone,nome:'Consultor da Donatella',destinatario:'duvida_consultor',ficticia:c.ficticia,empresaId}):{bloqueio:'MODELO_CONSULTOR_INDISPONIVEL'};
   if(!modelo||!variaveis||'bloqueio' in alvo){await tx.query("UPDATE atendimento_operacao.duvida_consultor SET estado='equipe',atualizada_em=now() WHERE id=$1",[nova.id]);return {r:{estado:'sem_duvida'},continuar:true};}
   const envio=await repo.enfileirarTx(tx,i,{conversaId:alvo.conversaId,versao:alvo.versao,idempotencia:idEstavel('envio-duvida-pergunta:'+nova.id),tipo:'template',modeloId:modelo.id,variaveis},'ia');
   await tx.query("INSERT INTO atendimento_operacao.duvida_consultor_mensagem(id,empresa_id,duvida_id,tipo,estado,intencao_id,mensagem_id,config_hash,modelo_hash,variaveis) VALUES($1,$2,$3,'pergunta','enfileirada',$4,$5,$6,$7,$8::jsonb)",[idEstavel('duvida-pergunta:'+nova.id),empresaId,nova.id,envio.id,envio.mensagemId,hashEnvio(cfg),hash(modelo),JSON.stringify(variaveis)]);
   await tx.query("UPDATE atendimento_operacao.duvida_consultor SET estado='enviada',atualizada_em=now() WHERE id=$1",[nova.id]);
   await repo.auditar(tx,i,nova.id,'duvida_pergunta_enfileirar',1);await repo.notificarChat(tx);
   return {r:{estado:'duvida_mensagem_enfileirada',intencaoId:envio.id,tipo:'pergunta'}};
  }
  // 3. Chamado ao plantão: pedido pelo consultor, sem como perguntar ou prazo vencido.
  const vencida=(await tx.query<LinhaDuvida>("SELECT * FROM atendimento_operacao.duvida_consultor WHERE empresa_id=$1 AND (estado='equipe' AND chamado_em IS NULL OR estado IN ('aguardando_envio','enviada') AND criada_em<=now()-make_interval(mins=>$2)) ORDER BY criada_em,id LIMIT 1 FOR UPDATE",[empresaId,cfg.esperaMin])).rows[0];
  if(vencida){
   const t=(await tx.query<{tarefa:TarefaIA}>('SELECT tarefa FROM atendimento_operacao.agente_tarefa WHERE id=$1',[vencida.tarefa_id])).rows[0]?.tarefa;
   if(t&&await tabelasChamadosTx(tx))await abrirChamadoTx(tx,t,vencida.caso_id,vencida.motivo);
   await tx.query("UPDATE atendimento_operacao.duvida_consultor SET estado='equipe',chamado_em=now(),atualizada_em=now() WHERE id=$1",[vencida.id]);
   await repo.auditar(tx,i,vencida.id,'duvida_chamado_abrir',1);await repo.notificarChat(tx);
   return {r:{estado:'duvida_chamado_aberto',duvidaId:vencida.id}};
  }
  // 4. Retomada concluída: a resposta ao cliente saiu (ou a conversa andou). Fecha o
  // chamado que estiver aberto e propõe guardar a resposta como conhecimento.
  const concluida=(await tx.query<LinhaDuvida&{decisao_estado:string|null;intencao_id:string|null;tarefa:TarefaIA;texto:string|null}>("SELECT d.*,a.decisao->>'estado' decisao_estado,a.intencao_id,a.tarefa,coalesce(d.resposta_texto,c.conteudo->'resposta'->>'texto') texto FROM atendimento_operacao.duvida_consultor d JOIN atendimento_operacao.agente_tarefa a ON a.id=d.tarefa_id JOIN atendimento_apoio.casos c ON c.empresa_id=d.empresa_id AND c.id=d.caso_id WHERE d.empresa_id=$1 AND d.estado='retomada' AND (a.decisao->>'estado'='rascunho' AND a.intencao_id IS NOT NULL OR a.decisao->>'estado'='invalidado') ORDER BY d.atualizada_em,d.id LIMIT 1 FOR UPDATE OF d",[empresaId])).rows[0];
  if(concluida){
   const c=await fixa(concluida),proposta=propostaConhecimento({tema:concluida.tarefa.tema,pergunta:concluida.tarefa.pergunta,resposta:concluida.texto??''}),nome=primeiroNome(c?.nome??'');
   await tx.query("UPDATE atendimento_operacao.duvida_consultor SET estado='concluida',proposta=$2::jsonb,atualizada_em=now() WHERE id=$1",[concluida.id,JSON.stringify(proposta)]);
   if(await tabelasChamadosTx(tx))await tx.query("UPDATE atendimento_operacao.chamado_humano SET estado='encerrado',resolvido_em=now(),atualizado_em=now() WHERE conversa_id=$1 AND estado='aberto'",[concluida.conversa_id]);
   if(proposta.estado==='aguardando')await tx.query("INSERT INTO atendimento_operacao.duvida_consultor_mensagem(id,empresa_id,duvida_id,tipo,texto,estado) VALUES($1,$2,$3,'proposta',$4,'pendente') ON CONFLICT DO NOTHING",[idEstavel('duvida-proposta:'+concluida.id),empresaId,concluida.id,TEXTOS_CONSULTOR.proposta(nome,proposta.resposta)]);
   else if(proposta.estado==='so_conversa')await avisoTx(tx,empresaId,TEXTOS_CONSULTOR.soConversa(nome,proposta.motivo),{duvidaId:concluida.id});
   await repo.auditar(tx,i,concluida.id,'duvida_concluir',1);await repo.notificarChat(tx);
   return {r:{estado:'duvida_concluida',duvidaId:concluida.id}};
  }
  // A retomada voltou a pedir apoio e o chamado não abriu junto: vai para o plantão.
  const travada=(await tx.query<{id:string}>("UPDATE atendimento_operacao.duvida_consultor d SET estado='equipe',atualizada_em=now() FROM atendimento_operacao.agente_tarefa a WHERE a.id=d.tarefa_id AND d.empresa_id=$1 AND d.estado='retomada' AND a.decisao->>'estado' IN ('aguardando_apoio','apoio_pendente') AND a.atualizada_em<now()-interval '1 minute' RETURNING d.id",[empresaId])).rows[0];
  if(travada)return {r:{estado:'sem_duvida'},continuar:true};
  // 5. Resposta recebida: grava no caso (fora daqui) e devolve a tarefa à fila.
  const respondida=(await tx.query<LinhaDuvida>("SELECT d.* FROM atendimento_operacao.duvida_consultor d WHERE d.empresa_id=$1 AND d.estado='respondida' ORDER BY coalesce(d.respondida_em,d.atualizada_em),d.id LIMIT 1",[empresaId])).rows[0];
  if(respondida)return {r:{estado:'sem_duvida'},respondida,...(cfg.delegacao?{delegacao:cfg.delegacao}:{})};
  // 6. Proposta decidida pelo consultor.
  const decidida=(await tx.query<LinhaDuvida>("SELECT * FROM atendimento_operacao.duvida_consultor WHERE empresa_id=$1 AND proposta->>'estado' IN ('guardar','corrigida','nao_guardar') ORDER BY atualizada_em,id LIMIT 1 FOR UPDATE",[empresaId])).rows[0];
  if(decidida?.proposta&&decidida.proposta.estado==='nao_guardar'){
   await tx.query(`UPDATE atendimento_operacao.duvida_consultor SET proposta=jsonb_set(proposta,'{estado}','"nao_guardada"'),atualizada_em=now() WHERE id=$1`,[decidida.id]);
   await avisoTx(tx,empresaId,TEXTOS_CONSULTOR.naoGuardado,{duvidaId:decidida.id});
   return {r:{estado:'duvida_conhecimento',duvidaId:decidida.id}};
  }
  if(decidida&&cfg.delegacao)return {r:{estado:'sem_duvida'} as ResultadoDuvidas,decidida,delegacao:cfg.delegacao};
  return {r:{estado:'sem_duvida'}};
 });
 if(etapa1.continuar)return processarDuvidas(p);
 if(etapa1.respondida){
  const d=etapa1.respondida,delegacao=etapa1.delegacao;
  // A resposta pelo WhatsApp vai para o caso; a da aba Dúvidas do painel já está nele.
  if(delegacao&&d.resposta_texto&&d.resposta_mensagem_id)await p.registrarResposta({delegacao,casoId:d.caso_id,mensagemId:d.resposta_mensagem_id,texto:d.resposta_texto}).catch(()=>undefined);
  return repo.transacao(async tx=>{
   await tx.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['duvidas-consultor:'+empresaId]);
   const atual=(await tx.query<{estado:string;conversa_estado:string;ultima_cliente_em:Date|null;nome:string}>("SELECT d.estado,v.estado conversa_estado,v.ultima_cliente_em,ct.nome FROM atendimento_operacao.duvida_consultor d JOIN atendimento_operacao.conversa v ON v.id=d.conversa_id JOIN atendimento_operacao.contato ct ON ct.id=v.contato_id WHERE d.id=$1 FOR UPDATE OF d",[d.id])).rows[0];
   if(atual?.estado!=='respondida')return {estado:'sem_duvida'} as ResultadoDuvidas;
   if(atual.conversa_estado!=='ia'){await tx.query("UPDATE atendimento_operacao.duvida_consultor SET estado='encerrada',atualizada_em=now() WHERE id=$1",[d.id]);return {estado:'duvida_encerrada',duvidaId:d.id} as ResultadoDuvidas;}
   // O WhatsApp só deixa responder o cliente até 24 h depois da última mensagem dele.
   const janelaAberta=!!atual.ultima_cliente_em&&atual.ultima_cliente_em.getTime()>Date.now()-86400000+60000;
   const retomada=janelaAberta?await p.retomar(tx,{empresaId,tarefaId:d.tarefa_id,duvidaId:d.id,casoId:d.caso_id}):null;
   if(!retomada){
    await tx.query("UPDATE atendimento_operacao.duvida_consultor SET estado='equipe',atualizada_em=now() WHERE id=$1",[d.id]);
    await avisoTx(tx,empresaId,janelaAberta?TEXTOS_CONSULTOR.retomadaFalhou(primeiroNome(atual.nome)):TEXTOS_CONSULTOR.janela(primeiroNome(atual.nome)),{duvidaId:d.id});
    return {estado:'duvida_encerrada',duvidaId:d.id} as ResultadoDuvidas;
   }
   await tx.query("UPDATE atendimento_operacao.duvida_consultor SET estado='retomada',atualizada_em=now() WHERE id=$1",[d.id]);
   await repo.auditar(tx,i,d.id,'duvida_retomar',1);
   return {estado:'duvida_retomada',duvidaId:d.id} as ResultadoDuvidas;
  });
 }
 if(etapa1.decidida?.proposta&&etapa1.decidida.proposta.estado!=='so_conversa'&&etapa1.delegacao){
  const d=etapa1.decidida,pr=d.proposta as Exclude<PropostaConhecimento,{estado:'so_conversa'}>;
  const r=await p.guardarConhecimento({delegacao:etapa1.delegacao,casoId:d.caso_id,pergunta:pr.pergunta,resposta:pr.resposta,categoria:pr.categoria}).catch(()=>({ok:false as const,motivo:'erro ao gravar'}));
  return repo.transacao(async tx=>{
   const final:PropostaConhecimento=r.ok?{...pr,estado:'guardada',candidatoId:r.candidatoId}:{...pr,estado:'falhou'};
   const u=await tx.query("UPDATE atendimento_operacao.duvida_consultor SET proposta=$2::jsonb,atualizada_em=now() WHERE id=$1 AND proposta->>'estado' IN ('guardar','corrigida')",[d.id,JSON.stringify(final)]);
   if(u.rowCount)await avisoTx(tx,empresaId,r.ok?TEXTOS_CONSULTOR.guardado:TEXTOS_CONSULTOR.naoGuardou(r.motivo),{duvidaId:d.id});
   return {estado:'duvida_conhecimento',duvidaId:d.id} as ResultadoDuvidas;
  });
 }
 return etapa1.r;
}

/** Fontes de apoio da conversa: as respostas do consultor das últimas 24 h. */
export async function fontesApoioTx(tx:PoolClient,t:TarefaIA):Promise<FonteIA[]>{
 if(!await tabelasDuvidasTx(tx))return [];
 // A resposta vem do WhatsApp do consultor ou da aba Dúvidas do painel (no caso de apoio).
 const r=await tx.query<{id:string;resposta_texto:string;respondida_em:Date;pergunta:string}>(`SELECT * FROM (SELECT d.id,coalesce(d.resposta_texto,c.conteudo->'resposta'->>'texto') resposta_texto,coalesce(d.respondida_em,(c.conteudo->'resposta'->>'recebidaEm')::timestamptz) respondida_em,a.tarefa->>'pergunta' pergunta FROM atendimento_operacao.duvida_consultor d JOIN atendimento_operacao.agente_tarefa a ON a.id=d.tarefa_id JOIN atendimento_apoio.casos c ON c.empresa_id=d.empresa_id AND c.id=d.caso_id WHERE d.conversa_id=$1 AND d.empresa_id=$2 AND d.estado IN ('respondida','retomada','concluida','equipe')) x WHERE length(x.resposta_texto)>0 AND x.respondida_em>now()-interval '24 hours' ORDER BY x.respondida_em DESC LIMIT 5`,[t.conversaId,t.empresaId]);
 return r.rows.map(d=>({id:d.id,versao:1,empresaId:t.empresaId,clienteId:t.clienteId,tema:t.tema,origem:'apoio' as const,estado:'aprovado' as const,inicio:new Date(d.respondida_em).getTime()-1000,fim:new Date(d.respondida_em).getTime()+VALIDADE_RESPOSTA_CONSULTOR_MS,conteudo:linhaTexto(`A Donatella perguntou à equipe da Grazing sobre esta mensagem do cliente: “${linhaVariavelChamado(d.pergunta??'',600)}”. Resposta da equipe, válida para esta conversa: ${d.resposta_texto}`,4000)}));
}

/** null: a intenção não é mensagem ao consultor. false: não deve sair. */
export async function validarEnvioDuvidaTx(tx:PoolClient,p:IntencaoOperacao,empresaId:string):Promise<boolean|null>{
 if(!await tabelasDuvidasTx(tx))return null;
 const a=(await tx.query<{empresa_id:string;tipo:'pergunta'|'proposta'|'aviso';texto:string|null;estado:string;config_hash:string;modelo_hash:string|null;variaveis:string[]|null;duvida_estado:string|null;proposta:PropostaConhecimento|null;conversa_estado:string|null}>(`SELECT x.empresa_id,x.tipo,x.texto,x.estado,x.config_hash,x.modelo_hash,x.variaveis,d.estado duvida_estado,d.proposta,v.estado conversa_estado FROM atendimento_operacao.duvida_consultor_mensagem x LEFT JOIN atendimento_operacao.duvida_consultor d ON d.id=x.duvida_id LEFT JOIN atendimento_operacao.conversa v ON v.id=d.conversa_id WHERE x.intencao_id=$1`,[p.id])).rows[0];
 if(!a)return null;
 if(a.empresa_id!==empresaId||a.estado!=='enfileirada')return false;
 const {configuracao:cfg}=await configuracaoDuvidasTx(tx);
 if(!configuracaoDuvidasPronta(cfg)||hashEnvio(cfg)!==a.config_hash||!mesmoTelefone(String(p.conteudo.telefone??''),cfg.telefone))return false;
 const c=(await tx.query<{telefone:string}>('SELECT c.telefone FROM atendimento_operacao.conversa v JOIN atendimento_operacao.contato c ON c.id=v.contato_id WHERE v.id=$1',[p.conversa_id])).rows[0];
 if(!c||!mesmoTelefone(c.telefone,cfg.telefone))return false;
 if(a.tipo==='pergunta'){
  if(a.duvida_estado!=='enviada'||a.conversa_estado!=='ia'||p.conteudo.tipo!=='template'||hash(p.conteudo.variaveis)!==hash(a.variaveis))return false;
  const m=await modeloAprovadoTx(tx,cfg.modeloNome);return !!m&&m.id===p.conteudo.modeloId&&hash(m)===a.modelo_hash;
 }
 if(p.conteudo.tipo!=='text'||p.conteudo.texto!==a.texto)return false;
 return a.tipo!=='proposta'||a.proposta?.estado==='enviada';
}

export type DuvidaAberta={id:string;conversaId:string;nome:string;resumo:string;criadaEm:string;equipeEm:string;estado:'aguardando_envio'|'enviada'|'respondida'|'retomada'};
/** Dúvidas esperando o consultor, para a faixa do Chat. */
export async function listarDuvidasAbertasTx(tx:PoolClient,empresaId:string):Promise<DuvidaAberta[]>{
 if(!await tabelasDuvidasTx(tx))return [];
 const {configuracao:cfg}=await configuracaoDuvidasTx(tx);
 const r=await tx.query<{id:string;conversa_id:string;nome:string;motivo:string;pergunta:string;criada_em:Date;estado:DuvidaAberta['estado']}>(`SELECT d.id,d.conversa_id,ct.nome,d.motivo,a.tarefa->>'pergunta' pergunta,d.criada_em,d.estado FROM atendimento_operacao.duvida_consultor d JOIN atendimento_operacao.conversa v ON v.id=d.conversa_id JOIN atendimento_operacao.contato ct ON ct.id=v.contato_id JOIN atendimento_operacao.agente_tarefa a ON a.id=d.tarefa_id WHERE d.empresa_id=$1 AND d.estado IN ('aguardando_envio','enviada','respondida','retomada') AND v.estado='ia' ORDER BY d.criada_em,d.id LIMIT 100`,[empresaId]);
 return r.rows.map(d=>({id:d.id,conversaId:d.conversa_id,nome:d.nome,resumo:linhaVariavelChamado(`${rotuloFaltouDuvida(d.motivo)}: “${linhaVariavelChamado(d.pergunta??'',200)}”`,300),criadaEm:new Date(d.criada_em).toISOString(),equipeEm:new Date(new Date(d.criada_em).getTime()+cfg.esperaMin*60000).toISOString(),estado:d.estado}));
}
/** Estado para o cartão de configuração: o que falta, templates compatíveis e números. */
export async function observarDuvidasTx(tx:PoolClient,empresaId:string){
 const {configuracao:cfg,versao}=await configuracaoDuvidasTx(tx),tabelas=await tabelasDuvidasTx(tx),m=cfg.modeloNome?await modeloAprovadoTx(tx,cfg.modeloNome):null;
 const compativel=(componentes:unknown)=>variaveisPerguntaDuvida(componentes,{cliente:'',pergunta:'',motivo:''})!==null;
 const modelos=(await tx.query<{nome:string;categoria:string|null;componentes:unknown}>("SELECT nome,categoria,componentes FROM atendimento_operacao.modelo WHERE estado='APPROVED' ORDER BY nome")).rows.filter(x=>compativel(x.componentes)).map(x=>({nome:x.nome,categoria:x.categoria??null,variaveis:variaveisModeloOperacao(x.componentes).length}));
 const numeros=tabelas?(await tx.query<{abertas:number;respondidas_7d:number;guardadas_7d:number;equipe_7d:number}>(`SELECT count(*) FILTER (WHERE estado IN ('aguardando_envio','enviada','respondida','retomada'))::int abertas,count(*) FILTER (WHERE respondida_em>now()-interval '7 days')::int respondidas_7d,count(*) FILTER (WHERE proposta->>'estado'='guardada' AND atualizada_em>now()-interval '7 days')::int guardadas_7d,count(*) FILTER (WHERE chamado_em>now()-interval '7 days')::int equipe_7d FROM atendimento_operacao.duvida_consultor WHERE empresa_id=$1`,[empresaId])).rows[0]:null;
 const pendencias:string[]=[];
 if(!tabelas)pendencias.push('O banco ainda não tem as tabelas de dúvidas (SQL 044).');
 if(!cfg.telefone)pendencias.push('Informe o seu celular.');
 if(!cfg.modeloNome)pendencias.push('Escolha o template da pergunta.');else if(!m)pendencias.push('O template escolhido não está aprovado na biblioteca.');else if(!compativel(m.componentes))pendencias.push('O template precisa ter 0 ou 3 variáveis (cliente, pergunta e o que faltou).');
 const {habilitado,telefone,modeloNome,esperaMin,diretoEquipe,delegacao}=cfg;
 return {configuracao:{habilitado,telefone,modeloNome,esperaMin,diretoEquipe},respondeEmNomeDe:delegacao?.nome??null,versao,pronto:pendencias.length===0,pendencias,modelos,abertas:numeros?.abertas??0,respondidas7d:numeros?.respondidas_7d??0,guardadas7d:numeros?.guardadas_7d??0,equipe7d:numeros?.equipe_7d??0};
}
