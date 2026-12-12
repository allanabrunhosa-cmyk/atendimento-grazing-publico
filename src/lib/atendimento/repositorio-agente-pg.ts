import 'server-only';
import {MOTIVO_RESPOSTA_REDIGIDA} from './ia-resposta-fundamentada';
import {MOTIVO_RESPOSTA_CONVERSA} from './ia-conversa';
import {clienteInforma,coletaCorporativa,dadosDeOrcamento,estadoVenda,motivoVendaEquipe,pedidoOrcamento,VENDA_LIVRE,type EstadoVenda,type MotivoVendaEquipe} from './encaminhamento-venda';
import {SKILL_CONSULTORA_VENDAS} from './skill-consultora-vendas';
import {ALERGIA,MUDANCA_PEDIDO_FEITO,PROBLEMA_NO_PEDIDO,RECLAMACAO} from './passagem-avisada';
import {possuiDadosPessoais} from './duvidas-aprendizagem';
import {telefoneCanonicoSql} from './operacao-chamado-humano';
import {LIMITE_CIDADES_ENTREGA,LIMITE_REGRAS_GRAZING,NOME_CIDADE,REGRAS_GRAZING_PADRAO,type RegrasGrazingAgente} from './regras-grazing';
import {aberturaGenerica,juntarMensagensSemResposta,mensagemSemLetras,respondeQuantasPessoas} from './mensagem-solta';
import {falhaSeguidaIA,type ChamadaIARegistrada} from './ia-falhas';
import { createHash, randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { contextoAtualIA, type ContextoIA, type DecisaoIA, type LimitesIA, type PendenciaApoioIA, type RepositorioIA, type TarefaIA, type TemaIA } from './ia-orquestrador';
import type {ObservacaoConsumoIA} from './ia-provedor-tipos';
import type {ObservacaoConsumoVoz} from './operacao-ferramentas';
import {aceitaEsforcoIA,ESFORCOS_IA,gastoEstimadoCentavos,type EsforcoIA} from './ia-modelos';

export type ConfiguracaoAgente = {
 modo: 'desligado'|'rascunho'|'automatico'; provedor?: ProvedorAgente; modelo: string; maxTokens: number; equipeApoio: string;
 limites: LimitesIA; custoCentavosDia: number; autoridadeAutomatica: boolean; grupoExterno: 'indisponivel';
 moedaOrcamento?: 'USD';
 /** Só nos modelos que aceitam; sem valor, vale o padrão do modelo. */
 esforco?: EsforcoIA;
};
export type ProvedorAgente = 'anthropic'|'google'|'openai';
export type FerramentaSkillAgente = 'search_products'|'get_order'|'delivery_conditions'|'available_slots'|'consultar_conhecimento'|'solicitar_apoio';
export type SkillAgente = {id:string;nome:string;finalidade:string;escopo:TemaIA[];habilitada:boolean;ferramentas:FerramentaSkillAgente[];versao:number;responsavelId:string};
export type ConfiguracaoSkillsAgente = {skills:SkillAgente[]};
export type TomAgente = {nome:string;persona:string;formalidade:'informal'|'equilibrada'|'formal';conciso:boolean;emojis:'nenhum'|'moderado';termosPreferidos:string[];termosProibidos:string[];exemplos:string[]};
/** Prompt central: a base de quem a Donatella é e de como ela atende e vende,
 * escrita pela equipe. Soma-se às skills e ao tom. Não substitui as regras fixas
 * do sistema: fatos só das fontes, formato da resposta e apoio humano. Vazio, não
 * entra na chamada. */
export type PromptCentralAgente = {texto:string};
export const LIMITE_PROMPT_CENTRAL=8000;
export const PROMPT_CENTRAL_PADRAO:PromptCentralAgente={texto:''};
export const FERRAMENTAS_SKILLS_AGENTE:readonly FerramentaSkillAgente[]=['search_products','get_order','delivery_conditions','available_slots','consultar_conhecimento','solicitar_apoio'];
const temas:readonly TemaIA[]=['produto','preco','estoque','frete','agenda','pedido','procedimento','alergia','excecao'];
export const TOM_AGENTE_PADRAO:TomAgente={nome:'Donatella',persona:'Assistente cordial da Grazing Table & Co.',formalidade:'equilibrada',conciso:true,emojis:'nenhum',termosPreferidos:[],termosProibidos:[],exemplos:[]};
export const SKILLS_AGENTE_PADRAO:ConfiguracaoSkillsAgente={skills:[
 {id:'catalogo',nome:'Catálogo',finalidade:'Consultar produtos, preços e disponibilidade nas ferramentas autorizadas.',escopo:['produto','preco','estoque'],habilitada:true,ferramentas:['search_products'],versao:1,responsavelId:'service:donatella-preparacao'},
 {id:'pedido',nome:'Pedidos',finalidade:'Consultar somente o pedido pertencente ao contato do atendimento.',escopo:['pedido'],habilitada:true,ferramentas:['get_order'],versao:1,responsavelId:'service:donatella-preparacao'},
 {id:'entrega',nome:'Entrega',finalidade:'Consultar condições de entrega revisadas.',escopo:['frete'],habilitada:true,ferramentas:['delivery_conditions'],versao:1,responsavelId:'service:donatella-preparacao'},
 {id:'agenda',nome:'Agenda',finalidade:'Consultar horários disponíveis sem criar compromissos.',escopo:['agenda'],habilitada:true,ferramentas:['available_slots'],versao:1,responsavelId:'service:donatella-preparacao'},
 {id:'conhecimento',nome:'Conhecimento',finalidade:'Consultar conhecimento aprovado e vigente.',escopo:['procedimento'],habilitada:true,ferramentas:['consultar_conhecimento'],versao:1,responsavelId:'service:donatella-preparacao'},
 SKILL_CONSULTORA_VENDAS,
 {id:'apoio',nome:'Apoio humano',finalidade:'Encaminhar dúvidas e exceções à equipe humana. O encaminhamento obrigatório é uma política permanente.',escopo:[...temas],habilitada:true,ferramentas:['solicitar_apoio'],versao:1,responsavelId:'service:donatella-preparacao'},
]};
const objeto=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
function campos(v:unknown,permitidos:readonly string[],codigo:string){if(!objeto(v)||Object.keys(v).some(k=>!permitidos.includes(k)))throw Error(codigo);}
function texto(v:unknown,max:number,multilinha=false){return typeof v==='string'&&v.trim().length>0&&v.length<=max&&!(multilinha?/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/:/[\x00-\x1f\x7f]/).test(v);}
function lista(v:unknown,max:number,item:(s:unknown)=>boolean){return Array.isArray(v)&&v.length<=max&&new Set(v).size===v.length&&v.every(item);}
export function normalizarConfiguracaoAgente(c:ConfiguracaoAgente):ConfiguracaoAgente {return {...c,provedor:c.provedor??'anthropic',moedaOrcamento:c.moedaOrcamento??'USD'};}
export function validarSkillsAgente(c:ConfiguracaoSkillsAgente){
 const erro='AGENTE_SKILLS_INVALIDAS';campos(c,['skills'],erro);
 if(!Array.isArray(c.skills)||c.skills.length>20||new Set(c.skills.map(s=>s?.id)).size!==c.skills.length)throw Error(erro);
 for(const s of c.skills){campos(s,['id','nome','finalidade','escopo','habilitada','ferramentas','versao','responsavelId'],erro);
  if(typeof s.id!=='string'||!/^[a-z][a-z0-9_-]{0,59}$/.test(s.id)||!texto(s.nome,80)||!texto(s.finalidade,1000,true)||!lista(s.escopo,9,v=>temas.includes(v as TemaIA))||s.escopo.length<1||typeof s.habilitada!=='boolean'||!lista(s.ferramentas,6,v=>FERRAMENTAS_SKILLS_AGENTE.includes(v as FerramentaSkillAgente))||!Number.isSafeInteger(s.versao)||s.versao<1||!texto(s.responsavelId,128))throw Error(erro);
 }
}
export function validarTomAgente(c:TomAgente){
 const erro='AGENTE_TOM_INVALIDO';campos(c,['nome','persona','formalidade','conciso','emojis','termosPreferidos','termosProibidos','exemplos'],erro);
 if(!texto(c.nome,80)||!texto(c.persona,1000,true)||!['informal','equilibrada','formal'].includes(c.formalidade)||typeof c.conciso!=='boolean'||!['nenhum','moderado'].includes(c.emojis)||!lista(c.termosPreferidos,30,v=>texto(v,80))||!lista(c.termosProibidos,30,v=>texto(v,80))||!lista(c.exemplos,10,v=>texto(v,1000,true))||JSON.stringify(c).length>8000)throw Error(erro);
}
export function validarPromptCentralAgente(c:PromptCentralAgente){
 const erro='AGENTE_PROMPT_INVALIDO';campos(c,['texto'],erro);
 if(typeof c.texto!=='string'||c.texto.length>LIMITE_PROMPT_CENTRAL||/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(c.texto)||/\b(?:sk-ant-|sk_live_|Bearer\s+\S{8,})/i.test(c.texto))throw Error(erro);
 // Telefone, e-mail ou CPF no prompt seriam repetidos a clientes sem fonte.
 if(possuiDadosPessoais(c.texto))throw Error('AGENTE_PROMPT_DADOS_PESSOAIS');
}
/** Regras da Grazing: não podem ficar vazias nem carregar telefone, e-mail, CPF
 * ou chave de acesso. A lista de cidades, quando vem, tem de 1 a 40 nomes sem repetir. */
export function validarRegrasGrazingAgente(c:RegrasGrazingAgente){
 const erro='AGENTE_REGRAS_INVALIDAS';campos(c,['texto','cidades'],erro);
 if(c.cidades!==undefined){
  const chave=(v:string)=>v.normalize('NFD').replace(/\p{M}/gu,'').toLocaleLowerCase('pt-BR').replace(/\s+/g,' ').trim();
  if(!Array.isArray(c.cidades)||!c.cidades.length||c.cidades.length>LIMITE_CIDADES_ENTREGA||c.cidades.some(v=>typeof v!=='string'||v!==v.trim()||!NOME_CIDADE.test(v))||new Set(c.cidades.map(chave)).size!==c.cidades.length)throw Error('AGENTE_REGRAS_CIDADES_INVALIDAS');
 }
 if(typeof c.texto!=='string'||!c.texto.trim()||c.texto.length>LIMITE_REGRAS_GRAZING||/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(c.texto)||/\b(?:sk-ant-|sk_live_|Bearer\s+\S{8,})/i.test(c.texto))throw Error(erro);
 if(possuiDadosPessoais(c.texto))throw Error('AGENTE_REGRAS_DADOS_PESSOAIS');
}
export function skillPermiteAgente(c:ConfiguracaoSkillsAgente,tema:TemaIA,ferramenta:FerramentaSkillAgente){
 // Solicitação humana obrigatória não depende de configuração de estilo/skill.
 return ferramenta==='solicitar_apoio'||c.skills.some(s=>s.habilitada&&s.escopo.includes(tema)&&s.ferramentas.includes(ferramenta));
}
export function perfilEstiloAgente(tom:TomAgente,skills:ConfiguracaoSkillsAgente,tema:TemaIA){
 validarTomAgente(tom);validarSkillsAgente(skills);
 return JSON.stringify({tom,skills:skills.skills.filter(s=>s.habilitada&&s.escopo.includes(tema)).map(s=>({nome:s.nome,finalidade:s.finalidade,escopo:s.escopo,ferramentas:s.ferramentas})),limite:'Somente apresentação. Não altera fatos, segurança, preços, autorização, apoio humano ou políticas.'});
}
/** Estilo atua apenas no enquadramento e separação. Fatos aprovados não são
 * resumidos, substituídos ou reinterpretados por persona, termos ou exemplos. */
export function comporTextoAgente(fatos:string[],tom:TomAgente):string {
 validarTomAgente(tom);
 let abertura=tom.formalidade==='formal'?'Segue a informação confirmada:':tom.formalidade==='informal'?'Vamos conferir:':'';
 if(tom.termosProibidos.some(t=>abertura.toLocaleLowerCase('pt-BR').includes(t.toLocaleLowerCase('pt-BR'))))abertura='';
 const emoji=tom.emojis==='moderado'&&!tom.termosProibidos.includes('🙂')?'🙂':'';
 return [abertura,...fatos,emoji].filter(Boolean).join(tom.conciso?'\n':'\n\n');
}
export async function invalidarConfiguracaoAgenteTx(tx:PoolClient,empresaId:string){
 // Só pendentes são canceladas. Uma transmissão já em curso conserva seu
 // recibo/lease e será revalidada; não se afirma que um POST em voo foi desfeito.
 const canceladas=await tx.query(`WITH canceladas AS (UPDATE atendimento_operacao.intencao i SET estado='cancelado',codigo='AGENTE_CONFIGURACAO_ALTERADA',atualizada_em=now() WHERE i.estado='pendente' AND i.autor_id='service:donatella-ia' AND (EXISTS(SELECT 1 FROM atendimento_operacao.agente_tarefa a WHERE a.empresa_id=$1 AND a.intencao_id=i.id) OR EXISTS(SELECT 1 FROM atendimento_operacao.timer t JOIN atendimento_operacao.agente_tarefa a ON a.id=(t.conteudo->>'tarefaId')::uuid WHERE a.empresa_id=$1 AND t.intencao_id=i.id) OR EXISTS(SELECT 1 FROM atendimento_operacao.alerta_apoio a WHERE a.empresa_id=$1 AND a.intencao_id=i.id)) RETURNING mensagem_id) UPDATE atendimento_operacao.mensagem SET estado='cancelado' WHERE id IN (SELECT mensagem_id FROM canceladas)`,[empresaId]);
 // Quem já foi passado para a equipe continua na fila dela: o caso segue aberto, o plantão
 // ainda é avisado e a resposta do consultor ainda retoma a conversa. A tarefa passa para a
 // versão nova sem o aviso preparado na antiga (os envios pendentes caíram acima); a pendência
 // de apoio volta a pedir o caso na versão nova, sem chamar a IA de novo.
 const mantidas=await tx.query(`UPDATE atendimento_operacao.agente_tarefa a SET configuracao_versao=c.versao,automatico_preparado=false FROM atendimento_operacao.configuracao c WHERE c.chave='agente' AND a.empresa_id=$1 AND a.configuracao_versao<>c.versao AND a.decisao->>'estado' IN ('apoio_pendente','aguardando_apoio')`,[empresaId]);
 // As demais, que ainda não saíram na versão antiga, são descartadas.
 const tarefas=await tx.query(`UPDATE atendimento_operacao.agente_tarefa a SET decisao_invalidada=coalesce(a.decisao_invalidada,a.decisao),decisao='{"estado":"invalidado","motivo":"AGENTE_CONFIGURACAO_ALTERADA","fontes":[],"enviosReais":false}'::jsonb,lease=NULL,lease_ate=NULL,automatico_preparado=false,atualizada_em=now() WHERE a.empresa_id=$1 AND a.configuracao_versao<>(SELECT versao FROM atendimento_operacao.configuracao WHERE chave='agente') AND (a.decisao IS NULL OR a.decisao->>'estado'='rascunho' AND (a.intencao_id IS NULL OR EXISTS(SELECT 1 FROM atendimento_operacao.intencao i WHERE i.id=a.intencao_id AND i.estado IN ('pendente','processando','cancelado'))))`,[empresaId]);
 await tx.query(`UPDATE atendimento_operacao.timer t SET estado='cancelado',codigo='AGENTE_CONFIGURACAO_ALTERADA' FROM atendimento_operacao.agente_tarefa a WHERE a.empresa_id=$1 AND a.id=(t.conteudo->>'tarefaId')::uuid AND t.estado='pendente'`,[empresaId]);
 // O alerta ao plantão só cai junto com a tarefa que deixou de esperar a equipe.
 await tx.query(`UPDATE atendimento_operacao.alerta_apoio l SET estado='cancelado',codigo='AGENTE_CONFIGURACAO_ALTERADA',atualizada_em=now() WHERE l.empresa_id=$1 AND l.estado='pendente' AND NOT EXISTS(SELECT 1 FROM atendimento_operacao.agente_tarefa a WHERE a.id=l.tarefa_id AND a.decisao->>'estado' IN ('apoio_pendente','aguardando_apoio'))`,[empresaId]);
 return {tarefasInvalidadas:tarefas.rowCount??0,tarefasMantidas:mantidas.rowCount??0,intencoesCanceladas:canceladas.rowCount??0};
}
/** Depois da chamada ao modelo, devolve ao limite do dia em que ela foi reservada a
 * parte da reserva que os tokens não gastaram. Fica com a reserva inteira o
 * resultado incerto, o consumo sem tokens informados, o modelo sem preço e a chamada
 * cuja configuração mudou no meio (a reserva daquela versão não é mais conhecida). */
async function devolverReservaNaoGastaTx(tx:PoolClient,empresaId:string,consumoId:string,versaoTarefa:string,o:ObservacaoConsumoIA){
 if(o.resultado==='incerta')return;
 const gasto=gastoEstimadoCentavos(o.provedor,o.modelo,o.consumo);if(gasto===null)return;
 const cfg=(await tx.query<{conteudo:ConfiguracaoAgente;versao:string}>("SELECT conteudo,versao FROM atendimento_operacao.configuracao WHERE chave='agente'")).rows[0];
 const reserva=cfg?.conteudo?.limites?.custoPorChamadaCentavos;
 if(!cfg||String(cfg.versao)!==String(versaoTarefa)||!Number.isSafeInteger(reserva)||reserva<=gasto)return;
 await tx.query(`UPDATE atendimento_operacao.agente_orcamento o SET reservado_centavos=o.reservado_centavos-$3 FROM atendimento_operacao.agente_consumo c WHERE c.id=$2 AND o.empresa_id=$1 AND o.dia=(c.criada_em AT TIME ZONE 'UTC')::date AND o.reservado_centavos>=$3`,[empresaId,consumoId,reserva-gasto]);
}
async function travarConfiguracaoTx(tx:PoolClient){
 const r=await tx.query<{conteudo:ConfiguracaoAgente;versao:string;tom:TomAgente}>(`SELECT a.conteudo,a.versao,t.conteudo tom FROM atendimento_operacao.configuracao a LEFT JOIN atendimento_operacao.configuracao t ON t.chave='agente_tom' WHERE a.chave='agente' FOR SHARE OF a`);if(!r.rows[0])throw Error('AGENTE_CONFIGURACAO_AUSENTE');return r.rows[0];
}
const id = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
function canonico(v:unknown):unknown {
 if(Array.isArray(v))return v.map(canonico);
 if(v!==null&&typeof v==='object')return Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonico((v as Record<string,unknown>)[k])]));
 if(v===null||typeof v==='string'||typeof v==='boolean'||typeof v==='number'&&Number.isFinite(v))return v;
 throw Error('AGENTE_TAREFA_SERIALIZACAO_INVALIDA');
}
export const hashConfiguracaoAgente = (v:unknown)=>createHash('sha256').update(JSON.stringify(canonico(v))).digest('hex');
export const hashTarefaAgente = (t:TarefaIA)=>hashConfiguracaoAgente(t);
const hashTarefa=hashTarefaAgente;
const hashId = (s: string) => { const b=createHash('sha256').update(s).digest('hex'); return `${b.slice(0,8)}-${b.slice(8,12)}-4${b.slice(13,16)}-a${b.slice(17,20)}-${b.slice(20,32)}`; };
/** Intenção de comprar ("como faço um pedido?", "quero encomendar"). Não é
 * consulta a um pedido existente: vai para o catálogo e a qualificação. */
const NOVO_PEDIDO = /\b(?:fa[zç](?:er|o|endo)?|fa[cç]o)\s+(?:o\s+|um\s+|uma\s+|meu\s+|minha\s+)?(?:pedido|encomenda)\b|\b(?:novo|nova)\s+(?:pedido|encomenda)\b|\bencomend(?:ar|o)\b|\bquero\s+(?:pedir|encomendar)\b/iu;
/** Ocasião, número de pessoas e preferência: respostas típicas da qualificação. */
const QUALIFICACAO_PRODUTO = /anivers|casamento|noivado|\bch[aá]\s+de\s+(?:beb[eê]|panela|revela|cozinha)|confraterniza|happy hour|comemora|\bfesta|piquenique|celebra|formatura|batizado|convidad|vegetarian|vegan|sem carne|\bsomos\s+(?:em\s+)?(?:\d{1,3}|dois|duas|tr[eê]s|quatro|cinco|seis|sete|oito|nove|dez)\b/iu;
/** Alergia, reembolso, reclamação, mudança de pedido já feito ou problema no
 * pedido recebido: vão para a equipe pelo próprio assunto, com ou sem venda na conversa. */
const excecaoPropria = (pergunta: string) => ALERGIA.test(pergunta) || RECLAMACAO.test(pergunta) || MUDANCA_PEDIDO_FEITO.test(pergunta) || PROBLEMA_NO_PEDIDO.test(pergunta);
/** "Quero que entregue às 17h", "preciso que seja entregue no sábado", "para ser
 * entregue amanhã": é a entrega que o cliente quer, não a situação de um pedido feito
 * ("já foi entregue?", "quando vai ser entregue?"). Vai para entrega. */
const ENTREGA_DESEJADA = /\bque\s+(?:(?:seja|sejam|fosse|fossem|me|nos|voc[eê]s?|vcs?|ela|ele)\s+)?entreguem?\b|\b(?:pra|para)\s+ser(?:em)?\s+entregues?\b/iu;
export function temaPergunta(pergunta: string): TemaIA {
 if (ALERGIA.test(pergunta)) return 'alergia';
 if (excecaoPropria(pergunta)) return 'excecao';
 // O pedido é pelo site; corporativo e quem não consegue pelo site vão para a equipe.
 if (motivoVendaEquipe(pergunta)) return 'excecao';
 // Orçamento: o conhecimento aprovado traz os dados que a Donatella solicita.
 if (pedidoOrcamento(pergunta)) return 'procedimento';
 // "Como faço um pedido?" é dúvida de procedimento (o caminho pelo site);
 // "quero fazer um pedido" já é a compra, que segue para o catálogo.
 if (NOVO_PEDIDO.test(pergunta)) return /\bcomo\b/iu.test(pergunta) ? 'procedimento' : 'produto';
 if (/\bpedido\b|rastre|status/i.test(pergunta) || /\bentregues?\b/i.test(pergunta) && !ENTREGA_DESEJADA.test(pergunta)) return 'pedido';
 if (/frete|entreg|bairro|endere[cç]o|cep/i.test(pergunta)) return 'frete';
 if (/agenda|agendar|hor[aá]rio|reserva/i.test(pergunta)) return 'agenda';
 if (/pre[cç]o|custa|valor|quanto/i.test(pergunta)) return 'preco';
 if (/estoque|dispon[ií]vel|disponibilidade/i.test(pergunta)) return 'estoque';
 if (/produto|cat[aá]logo|card[aá]pio|cesta|t[aá]bua|caf[eé]|op[cç][aã]o|recomend|sugest|\blink\b|\bcomprar\b|\bpresente\b|\bpessoas?\b|\bbrie\b|\bgrazing\b/i.test(pergunta) || QUALIFICACAO_PRODUTO.test(pergunta)) return 'produto';
 return 'procedimento';
}
const ENCERRAMENTO = /^\s*(?:ok|okay|obrigad[oa]|valeu|perfeito|combinado|beleza|tchau|at[eé] mais|ol[aá]|oi|bom dia|boa tarde|boa noite)\b/iu;
const REFERENCIA_OPCOES = /\b(?:ess[ae]s?|est[ae]s?|elas?|eles?|del[ae]s|primeir[ao]|segund[ao]|terceir[ao]|[uú]ltim[ao]|diferen[cç]a|maior|menor|mais barat[ao]|mais car[ao])\b/iu;
/** "Pode fechar pra mim?", "posso pedir por aqui?": no meio da venda, volta ao
 * catálogo para ela reforçar o site com o link do produto. */
const FECHAMENTO = /\b(?:fech(?:ar|a|o|amos)|compr(?:ar|o|a)|pe[cç]o|pedir|por aqui|whats\w*|zap|link)\b/iu;
const TEMAS_VENDA: readonly TemaIA[] = ['produto','preco','estoque'];
/** Durante uma conversa de produto, a resposta curta do cliente ("aniversário",
 * "a segunda", "qual a diferença delas?") continua no catálogo. Pergunta nova
 * sem referência às opções ("aceita Pix?") e despedida seguem o próprio assunto.
 * Com a venda já na equipe, o assunto de venda e o que o cliente informa em
 * seguida ("são 80 pessoas") também vão para ela; o mesmo vale para os dados do
 * orçamento que ele pediu. Se a Donatella acabou de perguntar para quantas pessoas,
 * o número solto ("2", "somente pra 2") também volta ao catálogo. */
export function temaComContexto(pergunta: string, anterior: TemaIA | null, venda: EstadoVenda = VENDA_LIVRE, ultimaDaDonatella?: string): TemaIA {
 // Primeiro contato corporativo: ela responde pedindo os dados do evento.
 if (coletaCorporativa(pergunta, venda) && !excecaoPropria(pergunta)) return 'procedimento';
 const proprio = temaPergunta(pergunta);
 if (proprio !== 'alergia' && (venda.motivo && (TEMAS_VENDA.includes(proprio) || pedidoOrcamento(pergunta) || clienteInforma(pergunta)) || venda.aguardandoOrcamento && dadosDeOrcamento(pergunta))) return 'excecao';
 // "Olá Grazing Table & Co, podem me ajudar?": o nome da Grazing não é pedido de produto.
 if (aberturaGenerica(pergunta)) return 'procedimento';
 if (pedidoOrcamento(pergunta)) return proprio;
 if (proprio === 'procedimento' && respondeQuantasPessoas(pergunta, ultimaDaDonatella)) return 'produto';
 if (proprio !== 'procedimento' || !anterior || !TEMAS_VENDA.includes(anterior) || ENCERRAMENTO.test(pergunta)) return proprio;
 return !pergunta.includes('?') || REFERENCIA_OPCOES.test(pergunta) || FECHAMENTO.test(pergunta) ? 'produto' : proprio;
}
/** Assunto e, quando a venda vai para a equipe, o motivo que ela vê no caso.
 * No primeiro contato corporativo, `coletaCorporativa` faz a Donatella pedir os
 * dados do evento; a resposta do cliente com eles vai para a equipe. */
export function classificarNaConversa(pergunta: string, anterior: TemaIA | null, venda: EstadoVenda, ultimaDaDonatella?: string): { tema: TemaIA; motivoEquipe?: MotivoVendaEquipe; coletaCorporativa?: true } {
 const tema = temaComContexto(pergunta, anterior, venda, ultimaDaDonatella);
 if (tema === 'procedimento' && coletaCorporativa(pergunta, venda) && !excecaoPropria(pergunta)) return { tema, coletaCorporativa: true };
 if (tema !== 'excecao') return { tema };
 const motivo = motivoVendaEquipe(pergunta) ?? (temaPergunta(pergunta) === 'excecao' ? null : venda.motivo ?? (venda.aguardandoOrcamento ? (venda.corporativo ? 'PEDIDO_CORPORATIVO' : 'ORCAMENTO') : null));
 return motivo ? { tema, motivoEquipe: motivo } : { tema };
}
/** Assunto da tarefa anterior (últimas 6 horas) e situação da venda: pedido
 * corporativo, dificuldade no site ou orçamento nas últimas 24 horas, prazo do
 * caso de apoio, sem resposta da equipe na conversa depois disso. Também a última
 * mensagem enviada antes desta, quando foi da Donatella. */
async function classificarMensagemTx(tx: PoolClient, pergunta: string, conversaId: string, mensagemId: string, excluirId?: string) {
 const r = await tx.query<{ tema: string | null; pergunta: string | null; recente: boolean; aberta: boolean }>(`SELECT t.tarefa->>'tema' tema,t.tarefa->>'pergunta' pergunta,t.criada_em>now()-interval '6 hours' recente,NOT EXISTS(SELECT 1 FROM atendimento_operacao.mensagem m WHERE m.conversa_id=t.conversa_id AND m.autor='humano' AND m.criada_em>t.criada_em) aberta FROM atendimento_operacao.agente_tarefa t WHERE t.conversa_id=$1 AND ($2::uuid IS NULL OR t.id<>$2::uuid) AND t.criada_em>now()-interval '24 hours' ORDER BY t.criada_em DESC,t.id DESC LIMIT 20`, [conversaId, excluirId ?? null]);
 const tema = r.rows[0]?.recente ? r.rows[0].tema : null;
 const enviada = (await tx.query<{ autor: string; conteudo: string }>(`SELECT autor,left(conteudo,2000) conteudo FROM atendimento_operacao.mensagem WHERE conversa_id=$1 AND autor<>'cliente' AND (criada_em,id)<(SELECT criada_em,id FROM atendimento_operacao.mensagem WHERE id=$2) ORDER BY criada_em DESC,id DESC LIMIT 1`, [conversaId, mensagemId])).rows[0];
 return classificarNaConversa(pergunta, tema && (temas as readonly string[]).includes(tema) ? tema as TemaIA : null, estadoVenda(r.rows.filter(v => v.aberta && v.pergunta).map(v => v.pergunta!).reverse()), enviada?.autor === 'ia' ? enviada.conteudo : undefined);
}
export function validarConfiguracaoAgente(c: ConfiguracaoAgente) {
 campos(c,['modo','provedor','modelo','maxTokens','equipeApoio','limites','custoCentavosDia','moedaOrcamento','autoridadeAutomatica','grupoExterno','esforco'],'AGENTE_CONFIGURACAO_INVALIDA');
 if(c.esforco!==undefined&&(!ESFORCOS_IA.includes(c.esforco)||!aceitaEsforcoIA(c.provedor,c.modelo)))throw Error('AGENTE_CONFIGURACAO_INVALIDA');
 const provedor=c.provedor??'anthropic',padraoModelo=provedor==='anthropic'?/^claude-[a-z0-9-]{1,80}$/:provedor==='google'?/^gemini-[a-z0-9.-]{1,80}$/:/^(gpt-[a-z0-9.-]{1,80}|o[1-9][a-z0-9.-]{0,80})$/;
 if (!['anthropic','google','openai'].includes(provedor)||c.moedaOrcamento!==undefined&&c.moedaOrcamento!=='USD'||!['desligado','rascunho','automatico'].includes(c.modo) || typeof c.modelo!=='string' || c.modelo.length>90 || c.modelo!==''&&!padraoModelo.test(c.modelo) || c.modo!=='desligado'&&!c.modelo || !Number.isSafeInteger(c.maxTokens)||c.maxTokens<64||c.maxTokens>2048 || !/^[A-Za-z0-9_-]{1,100}$/.test(c.equipeApoio) || !Number.isSafeInteger(c.custoCentavosDia)||c.custoCentavosDia<0||c.custoCentavosDia>100000 || typeof c.autoridadeAutomatica!=='boolean'||c.grupoExterno!=='indisponivel')throw Error('AGENTE_CONFIGURACAO_INVALIDA');
 const l=c.limites;
 if(!l||typeof l!=='object'||Array.isArray(l)||Object.keys(l).length!==5||Object.keys(l).some(k=>!['maxChamadas','custoPorChamadaCentavos','maxCustoCentavos','maxDuracaoMs','timeoutChamadaMs'].includes(k)))throw Error('AGENTE_LIMITES_INVALIDOS');
 if (!l||!Object.values(l).every(v=>Number.isSafeInteger(v)&&v>=0)||l.maxChamadas<1||l.maxChamadas>5||l.maxDuracaoMs<1000||l.maxDuracaoMs>60000||l.timeoutChamadaMs<100||l.timeoutChamadaMs>l.maxDuracaoMs||l.custoPorChamadaCentavos>10000||l.maxCustoCentavos>30000)throw Error('AGENTE_LIMITES_INVALIDOS');
 if (c.modo!=='desligado'&&(l.custoPorChamadaCentavos<1||l.maxCustoCentavos<l.custoPorChamadaCentavos||c.custoCentavosDia<l.custoPorChamadaCentavos))throw Error('AGENTE_ORCAMENTO_NAO_AUTORIZADO');
}

/** Mensagens de texto do cliente logo antes desta (até 4, nas últimas 6 horas) que
 * ninguém respondeu: sem mensagem da equipe ou da Donatella depois delas e sem tarefa
 * já resolvida. Reação no meio não interrompe; mídia interrompe. */
async function mensagensSemRespostaTx(tx: PoolClient, conversaId: string, mensagemId: string): Promise<string[]> {
 const r = await tx.query<{ autor: string; tipo: string; conteudo: string; estado: string | null; reacao: boolean }>(`SELECT m.autor,m.tipo,left(m.conteudo,2000) conteudo,a.decisao->>'estado' estado,coalesce(m.metadados->'projecaoRecebida'->>'formato'='reaction',false) reacao FROM atendimento_operacao.mensagem m LEFT JOIN atendimento_operacao.agente_tarefa a ON a.mensagem_id=m.id WHERE m.conversa_id=$1 AND (m.criada_em,m.id)<(SELECT criada_em,id FROM atendimento_operacao.mensagem WHERE id=$2) AND m.criada_em>now()-interval '6 hours' ORDER BY m.criada_em DESC,m.id DESC LIMIT 8`, [conversaId, mensagemId]);
 const textos: string[] = [];
 for (const m of r.rows) {
  if (m.reacao) continue;
  if (m.autor !== 'cliente' || m.tipo !== 'text' || m.estado !== null && m.estado !== 'invalidado' || textos.length === 4) break;
  textos.unshift(m.conteudo);
 }
 return textos;
}

/** Callback da recepção, dentro do commit da mensagem. Importadores nunca o
 * chamam. Releitura confirma autoria/ID/versão e flag de histórico, sem backfill. */
// Plantões e consultor comparados sem o nono dígito: o WhatsApp entrega celulares antigos sem ele.
const C=telefoneCanonicoSql;
export async function programarMensagemAgenteTx(tx: PoolClient, p: {empresaId:string;conversaId:string;mensagemId:string;versao:number;conteudo:string;tipo:string}) {
 if (!/^[A-Za-z0-9_-]{1,100}$/.test(p.empresaId)||!id.test(p.conversaId)||!id.test(p.mensagemId)||!Number.isSafeInteger(p.versao)||p.versao<1||typeof p.conteudo!=='string'||p.conteudo.length>65536)throw Error('AGENTE_MENSAGEM_INVALIDA');
 const r=await tx.query<{contato_id:string;estado:string;versao:string;importada:boolean;autor:string;conteudo:string;tipo:string;interno:boolean;elegivel:boolean}>(`SELECT c.contato_id,c.estado,c.versao,m.importada,m.autor,m.conteudo,m.tipo,(ct.memoria->>'destinatarioInterno' IN ('alerta_apoio','chamado_humano','duvida_consultor') OR f.conteudo->'alertaApoio'->>'habilitado'='true' AND f.conteudo->'alertaApoio'->>'telefone'=ct.telefone OR ${C('ct.telefone')} IN (${C("h.conteudo->'telefones'->>'comercial'")},${C("h.conteudo->'telefones'->>'suporte'")},${C("h.conteudo->'telefones'->>'gestor'")}) OR ${C('ct.telefone')}=${C("d.conteudo->>'telefone'")}) interno,EXISTS(SELECT 1 FROM atendimento_operacao.agente_controle g JOIN atendimento_operacao.configuracao a ON a.chave='agente' WHERE g.empresa_id=$3 AND g.ativada_em IS NOT NULL AND m.criada_em>g.ativada_em AND a.conteudo->>'modo'='automatico' AND a.conteudo->>'autoridadeAutomatica'='true') elegivel FROM atendimento_operacao.conversa c JOIN atendimento_operacao.contato ct ON ct.id=c.contato_id JOIN atendimento_operacao.mensagem m ON m.conversa_id=c.id LEFT JOIN atendimento_operacao.configuracao f ON f.chave='agente_legado' LEFT JOIN atendimento_operacao.configuracao h ON h.chave='chamados_humano' LEFT JOIN atendimento_operacao.configuracao d ON d.chave='duvidas_consultor' WHERE c.id=$1 AND m.id=$2`,[p.conversaId,p.mensagemId,p.empresaId]);
 const v=r.rows[0]; if (!v||!v.elegivel||v.interno||v.importada||v.autor!=='cliente'||v.estado!=='ia'||Number(v.versao)!==p.versao||v.conteudo!==p.conteudo||v.tipo!==p.tipo)return {agendada:false} as const;
 await tx.query("UPDATE atendimento_operacao.timer SET estado='cancelado' WHERE conversa_id=$1 AND estado='pendente' AND versao_conversa IS DISTINCT FROM $2",[p.conversaId,p.versao]);
 // O histórico mantém o conteúdo integral. Texto além do limite do modelo
 // exige apoio humano, sem impedir o commit da recepção nem inferir um recorte.
 const extensa=p.conteudo.length>4000||['document','video','unsupported'].includes(p.tipo);
 // "?", número ou emoji sozinho completa o que o cliente escreveu antes e ficou sem resposta.
 const anteriores=p.tipo==='text'&&mensagemSemLetras(p.conteudo)?await mensagensSemRespostaTx(tx,p.conversaId,p.mensagemId):[];
 const texto=anteriores.length?juntarMensagensSemResposta(p.conteudo,anteriores):p.conteudo;
 const tarefa:TarefaIA={id:hashId(`agente:${p.empresaId}:${p.mensagemId}`),atorId:'service:donatella-ia',empresaId:p.empresaId,conversaId:p.conversaId,clienteId:v.contato_id,versao:p.versao,mensagemOrigemId:p.mensagemId,pergunta:texto.trim().slice(0,4000)||'O cliente enviou uma mídia. Confira o conteúdo preservado.',...(extensa?{tema:'excecao' as const}:await classificarMensagemTx(tx,texto,p.conversaId,p.mensagemId)),...(['image','audio'].includes(p.tipo)?{midia:{tipo:p.tipo==='image'?'imagem' as const:'audio' as const,preservada:false}}:{})};
 await tx.query(`INSERT INTO atendimento_operacao.agente_tarefa(id,empresa_id,conversa_id,mensagem_id,versao_conversa,tarefa,hash,configuracao_versao) SELECT $1,$2,$3,$4,$5,$6::jsonb,$7,versao FROM atendimento_operacao.configuracao WHERE chave='agente' ON CONFLICT(mensagem_id) DO NOTHING`,[tarefa.id,p.empresaId,p.conversaId,p.mensagemId,p.versao,JSON.stringify(tarefa),hashTarefa(tarefa)]);
 return {agendada:true,tarefaId:tarefa.id} as const;
}

/** O consultor respondeu a dúvida desta tarefa: ela volta à fila, marcada como
 * retomada, na versão atual da conversa. A decisão anterior fica preservada em
 * decisao_invalidada; as chamadas e o custo da primeira rodada viram a base. */
export async function retomarTarefaTx(tx:PoolClient,p:{empresaId:string;tarefaId:string;duvidaId:string;casoId:string}):Promise<TarefaIA|null>{
 if(!id.test(p.tarefaId)||!id.test(p.duvidaId)||!id.test(p.casoId))throw Error('AGENTE_RETOMADA_INVALIDA');
 const cfg=await travarConfiguracaoTx(tx);
 const a=(await tx.query<{tarefa:TarefaIA;decisao:DecisaoIA|null;intencao_id:string|null;chamadas:number;custo_reservado_centavos:string;lease_ate:Date|null}>('SELECT tarefa,decisao,intencao_id,chamadas,custo_reservado_centavos,lease_ate FROM atendimento_operacao.agente_tarefa WHERE id=$1 AND empresa_id=$2 FOR UPDATE',[p.tarefaId,p.empresaId])).rows[0];
 if(!a||a.tarefa.retomada||!a.decisao||!['aguardando_apoio','apoio_pendente'].includes(a.decisao.estado)||a.lease_ate&&a.lease_ate.getTime()>Date.now())return null;
 // Na conversa, o cliente já recebeu "vou verificar e já te retorno". Esse aviso tem envio próprio:
 // se ele já saiu (ou foi recusado), a tarefa volta à fila livre para enviar a resposta.
 if(a.intencao_id){const envio=(await tx.query<{estado:string}>('SELECT estado FROM atendimento_operacao.intencao WHERE id=$1',[a.intencao_id])).rows[0];if(!envio||['pendente','processando','incerto'].includes(envio.estado))return null;}
 const c=(await tx.query<{estado:string;versao:string}>('SELECT estado,versao FROM atendimento_operacao.conversa WHERE id=$1 FOR SHARE',[a.tarefa.conversaId])).rows[0];if(c?.estado!=='ia')return null;
 const nova:TarefaIA={...a.tarefa,versao:Number(c.versao),retomada:{duvidaId:p.duvidaId,casoId:p.casoId,chamadasBase:a.chamadas,custoBase:Number(a.custo_reservado_centavos)}};
 await tx.query('UPDATE atendimento_operacao.agente_tarefa SET tarefa=$2::jsonb,hash=$3,versao_conversa=$4,configuracao_versao=$5,decisao_invalidada=coalesce(decisao_invalidada,decisao),decisao=NULL,automatico_preparado=false,intencao_id=NULL,emitida_em=NULL,lease=NULL,lease_ate=NULL,atualizada_em=now() WHERE id=$1',[p.tarefaId,JSON.stringify(nova),hashTarefa(nova),nova.versao,cfg.versao]);
 await tx.query('INSERT INTO atendimento_operacao.agente_evento(id,tarefa_id,codigo) VALUES($1,$2,$3)',[randomUUID(),p.tarefaId,'RETOMADA_APOS_RESPOSTA']);
 return nova;
}

/** Limite do dia que vale: o do painel, sem passar do teto da configuração privada do
 * servidor. O painel acima do teto (o teto baixou depois de salvo) não trava a Donatella:
 * ela segue respondendo até o teto. Para salvar, o painel continua precisando caber no teto. */
export function limiteDiaEfetivoCentavos(painelCentavos:number,tetoCentavos:number){return Math.max(0,Math.min(painelCentavos,tetoCentavos));}

export class RepositorioAgentePg implements RepositorioIA {
 /** `tetoCentavosDia` é o teto da configuração privada; sem ele, vale só o limite do painel. */
 constructor(readonly pool:Pool,readonly empresaId:string,readonly tetoCentavosDia=Number.MAX_SAFE_INTEGER) {if(!/^[A-Za-z0-9_-]{1,100}$/.test(empresaId))throw Error('AGENTE_EMPRESA_INVALIDA');if(!Number.isSafeInteger(tetoCentavosDia)||tetoCentavosDia<0)throw Error('AGENTE_ORCAMENTO_INVALIDO');}
 private async tx<T>(executar:(tx:PoolClient)=>Promise<T>) {
  const c=await this.pool.connect();try {await c.query('BEGIN');await c.query("SET LOCAL lock_timeout='2s';SET LOCAL statement_timeout='5s'"); const b=await c.query<{nome:string}>('SELECT current_database() nome');if(!['donatella_operacao','donatella_ensaio_operacao'].includes(b.rows[0]?.nome))throw Error('DESTINO_AGENTE_RECUSADO');const r=await executar(c);await c.query('COMMIT');return r;}catch(e){await c.query('ROLLBACK').catch(()=>undefined);throw e;}finally{c.release();}
 }
 async configuracao():Promise<{configuracao:ConfiguracaoAgente;versao:number;skills:ConfiguracaoSkillsAgente;tom:TomAgente;prompt:PromptCentralAgente;regras:RegrasGrazingAgente}> {return this.tx(async tx=>{
  const r=await tx.query<{conteudo:ConfiguracaoAgente;versao:string;skills:ConfiguracaoSkillsAgente;tom:TomAgente;prompt:PromptCentralAgente|null;regras:RegrasGrazingAgente|null}>(`SELECT a.conteudo,a.versao,s.conteudo skills,t.conteudo tom,p.conteudo prompt,g.conteudo regras FROM atendimento_operacao.configuracao a LEFT JOIN atendimento_operacao.configuracao s ON s.chave='agente_skills' LEFT JOIN atendimento_operacao.configuracao t ON t.chave='agente_tom' LEFT JOIN atendimento_operacao.configuracao p ON p.chave='agente_prompt' LEFT JOIN atendimento_operacao.configuracao g ON g.chave='agente_regras' WHERE a.chave='agente'`);const c=r.rows[0];if(!c)throw Error('AGENTE_CONFIGURACAO_AUSENTE');
  const skills=c.skills??SKILLS_AGENTE_PADRAO,tom=c.tom??TOM_AGENTE_PADRAO,prompt=c.prompt??PROMPT_CENTRAL_PADRAO,regras=c.regras??REGRAS_GRAZING_PADRAO;validarConfiguracaoAgente(c.conteudo);validarSkillsAgente(skills);validarTomAgente(tom);validarPromptCentralAgente(prompt);validarRegrasGrazingAgente(regras);return {configuracao:normalizarConfiguracaoAgente(c.conteudo),versao:Number(c.versao),skills,tom,prompt,regras};
 });}
 async configuracaoVigente(t:TarefaIA,versao?:number):Promise<boolean>{return this.tx(async tx=>{
  const r=await tx.query(`SELECT 1 FROM atendimento_operacao.agente_tarefa a JOIN atendimento_operacao.configuracao c ON c.chave='agente' AND c.versao=a.configuracao_versao WHERE a.id=$1 AND a.empresa_id=$2 AND a.hash=$3 AND ($4::bigint IS NULL OR c.versao=$4)`,[t.id,this.empresaId,hashTarefa(t),versao??null]);return r.rowCount===1;
 });}
 async contexto(t:TarefaIA):Promise<ContextoIA|null> {
  if(t.empresaId!==this.empresaId)return null;
  return this.tx(async tx=>{const r=await tx.query<{contato_id:string;estado:string;versao:string;modo:string}>(`SELECT c.contato_id,c.estado,c.versao,f.conteudo->>'modo' modo FROM atendimento_operacao.conversa c JOIN atendimento_operacao.agente_tarefa a ON a.conversa_id=c.id JOIN atendimento_operacao.configuracao f ON f.chave='agente' AND f.versao=a.configuracao_versao WHERE c.id=$1 AND a.id=$2 AND a.empresa_id=$3`,[t.conversaId,t.id,this.empresaId]);const c=r.rows[0];return c?{empresaId:this.empresaId,conversaId:t.conversaId,clienteId:c.contato_id,versao:Number(c.versao),estado:c.estado==='ia'?'ia':c.estado==='encerrada'?'encerrada':'humano',modo:c.modo==='automatico'?'automatico':'rascunho'}:null;});
 }
 async proxima():Promise<TarefaIA|null> {return this.tx(async tx=>{const r=await tx.query<{tarefa:TarefaIA}>(`SELECT a.tarefa FROM atendimento_operacao.agente_tarefa a CROSS JOIN atendimento_operacao.configuracao f WHERE a.empresa_id=$1 AND f.chave='agente' AND (a.decisao IS NULL OR a.decisao->>'estado'='apoio_pendente' AND a.atualizada_em<now()-interval '30 seconds' OR a.decisao->>'estado' IN ('rascunho','aguardando_apoio') AND a.automatico_preparado AND a.emitida_em IS NULL AND f.conteudo->>'modo'='automatico' AND f.conteudo->>'autoridadeAutomatica'='true') AND (a.lease_ate IS NULL OR a.lease_ate<=now()) ORDER BY a.criada_em,a.id LIMIT 1`,[this.empresaId]);return r.rows[0]?.tarefa??null;});}
 async reservar(t:TarefaIA,agora:number,leaseMs:number) {
  if(!contextoAtualIA(t,await this.contexto(t)))return null;
  return this.tx(async tx=>{
   const cfg=await travarConfiguracaoTx(tx);
   const r=await tx.query<{hash:string;decisao:DecisaoIA|null;lease:string|null;lease_ate:Date|null;configuracao_versao:string}>('SELECT hash,decisao,lease,lease_ate,configuracao_versao FROM atendimento_operacao.agente_tarefa WHERE id=$1 AND empresa_id=$2 FOR UPDATE',[t.id,this.empresaId]);const a=r.rows[0];if(!a||a.hash!==hashTarefa(t))throw Error('AGENTE_TAREFA_DIVERGENTE');if(a.configuracao_versao!==cfg.versao)return null;
   if(a.decisao&&a.decisao.estado!=='apoio_pendente')return {lease:a.lease??'',decisao:a.decisao};if(a.lease_ate&&a.lease_ate.getTime()>agora)return null;
   const lease=randomUUID();await tx.query('UPDATE atendimento_operacao.agente_tarefa SET lease=$2,lease_ate=$3,atualizada_em=now() WHERE id=$1',[t.id,lease,new Date(agora+leaseMs)]);return {lease,...(a.decisao?{decisao:a.decisao}:{})};
  });
 }
 /** Reserva uma chamada da tarefa. A chamada ao modelo também reserva no limite diário
  * da API; a consulta (`semCustoApi`) só conta no número de chamadas da tarefa. */
 async reservarChamada(tarefaId:string,lease:string,limites:LimitesIA,agora:number,semCustoApi=false) {
  return this.tx(async tx=>{
   const cfg=await travarConfiguracaoTx(tx);
   const a=(await tx.query<{tarefa:TarefaIA;lease:string;lease_ate:Date;decisao:DecisaoIA|null;chamadas:number;custo_reservado_centavos:string;configuracao_versao:string}>('SELECT * FROM atendimento_operacao.agente_tarefa WHERE id=$1 AND empresa_id=$2 FOR UPDATE',[tarefaId,this.empresaId])).rows[0];
   // Na retomada, os limites da tarefa contam a partir do que a primeira rodada já usou.
   const base=a?.tarefa.retomada,chamadas=a?a.chamadas-(base?.chamadasBase??0):0,custo=a?Number(a.custo_reservado_centavos)-(base?.custoBase??0):0;
   if(!a||a.configuracao_versao!==cfg.versao||a.lease!==lease||!a.lease_ate||a.lease_ate.getTime()<=agora||a.decisao||chamadas>=limites.maxChamadas||!semCustoApi&&custo+limites.custoPorChamadaCentavos>limites.maxCustoCentavos)return false;
   const c=(await tx.query<{estado:string;versao:string}>('SELECT estado,versao FROM atendimento_operacao.conversa WHERE id=$1 FOR SHARE',[a.tarefa.conversaId])).rows[0];if(c?.estado!=='ia'||Number(c.versao)!==a.tarefa.versao)return false;
   const config=cfg.conteudo,limiteDia=config?limiteDiaEfetivoCentavos(config.custoCentavosDia,this.tetoCentavosDia):0;
   if(!config||config.modo==='desligado'||limiteDia<limites.custoPorChamadaCentavos)return false;
   if(!semCustoApi){
    const dia=new Date(agora).toISOString().slice(0,10);await tx.query('INSERT INTO atendimento_operacao.agente_orcamento(empresa_id,dia) VALUES($1,$2) ON CONFLICT DO NOTHING',[this.empresaId,dia]);
    const b=await tx.query('UPDATE atendimento_operacao.agente_orcamento SET reservado_centavos=reservado_centavos+$3 WHERE empresa_id=$1 AND dia=$2 AND reservado_centavos+$3<=$4 RETURNING reservado_centavos',[this.empresaId,dia,limites.custoPorChamadaCentavos,limiteDia]);if(b.rowCount!==1)return false;
   }
   await tx.query('UPDATE atendimento_operacao.agente_tarefa SET chamadas=chamadas+1,custo_reservado_centavos=custo_reservado_centavos+$2,atualizada_em=now() WHERE id=$1',[tarefaId,semCustoApi?0:limites.custoPorChamadaCentavos]);return true;
  });
 }
 async preservarApoio(t:TarefaIA,lease:string,d:PendenciaApoioIA,agora:number):Promise<PendenciaApoioIA|null> {return this.tx(async tx=>{
  const cfg=await travarConfiguracaoTx(tx);
  const r=await tx.query<{decisao:DecisaoIA|null}>(`SELECT decisao FROM atendimento_operacao.agente_tarefa WHERE id=$1 AND empresa_id=$2 AND hash=$3 AND lease=$4 AND lease_ate>$5 AND configuracao_versao=$6 FOR UPDATE`,[t.id,this.empresaId,hashTarefa(t),lease,new Date(agora),cfg.versao]);const a=r.rows[0];if(!a||a.decisao&&a.decisao.estado!=='apoio_pendente')return null;
  if(a.decisao?.estado==='apoio_pendente'&&(a.decisao.motivo!==d.motivo||JSON.stringify(a.decisao.fontes)!==JSON.stringify(d.fontes)))throw Error('AGENTE_APOIO_DIVERGENTE');
  await tx.query('UPDATE atendimento_operacao.agente_tarefa SET decisao=$2::jsonb,atualizada_em=now() WHERE id=$1',[t.id,JSON.stringify(d)]);return d;
 });}
 async concluir(t:TarefaIA,lease:string,d:DecisaoIA,agora:number):Promise<DecisaoIA|null> {return this.tx(async tx=>{
  const cfg=await travarConfiguracaoTx(tx);
  const a=(await tx.query<{decisao:DecisaoIA|null;configuracao_versao:string}>(`SELECT decisao,configuracao_versao FROM atendimento_operacao.agente_tarefa WHERE id=$1 AND empresa_id=$2 AND hash=$3 AND lease=$4 AND lease_ate>$5 FOR UPDATE`,[t.id,this.empresaId,hashTarefa(t),lease,new Date(agora)])).rows[0];if(!a)return null;if(a.decisao&&a.decisao.estado!=='apoio_pendente')return a.decisao;
  const c=(await tx.query<{estado:string;versao:string}>('SELECT estado,versao FROM atendimento_operacao.conversa WHERE id=$1 FOR SHARE',[t.conversaId])).rows[0];let final:DecisaoIA=c?.estado==='ia'&&Number(c.versao)===t.versao&&a.configuracao_versao===cfg.versao?d:{estado:'invalidado',motivo:'CONTEXTO_OU_CONFIGURACAO_INVALIDO',fontes:[],enviosReais:false};
  if(final.estado==='rascunho'&&final.texto&&final.motivo!=='FORA_HORARIO'&&final.motivo!==MOTIVO_RESPOSTA_REDIGIDA&&final.motivo!==MOTIVO_RESPOSTA_CONVERSA){
   const estilizado=comporTextoAgente([final.texto],cfg.tom??TOM_AGENTE_PADRAO);
   final=estilizado.length<=4096?{...final,texto:estilizado}:{estado:'invalidado',motivo:'AGENTE_ESTILO_LIMITE_EXCEDIDO',fontes:final.fontes,enviosReais:false};
  }
  await tx.query(`UPDATE atendimento_operacao.agente_tarefa SET decisao=$2::jsonb,automatico_preparado=(($2::jsonb->>'estado'='rascunho' OR $2::jsonb->>'estado'='aguardando_apoio' AND $2::jsonb->>'texto' IS NOT NULL) AND EXISTS(SELECT 1 FROM atendimento_operacao.configuracao WHERE chave='agente' AND conteudo->>'modo'='automatico' AND conteudo->>'autoridadeAutomatica'='true')),lease=NULL,lease_ate=NULL,atualizada_em=now() WHERE id=$1`,[t.id,JSON.stringify(final)]);return final;
 });}
 async invalidarObsoleta(t:TarefaIA) {return this.tx(async tx=>{const cfg=await travarConfiguracaoTx(tx);const r=await tx.query(`UPDATE atendimento_operacao.agente_tarefa a SET decisao_invalidada=coalesce(a.decisao_invalidada,a.decisao),decisao='{"estado":"invalidado","motivo":"CONTEXTO_OU_CONFIGURACAO_INVALIDO","fontes":[],"enviosReais":false}'::jsonb,lease=NULL,lease_ate=NULL,atualizada_em=now() FROM atendimento_operacao.conversa c WHERE a.id=$1 AND a.empresa_id=$2 AND c.id=a.conversa_id AND (c.estado<>'ia' OR c.versao<>a.versao_conversa OR a.configuracao_versao<>$3) AND (a.decisao IS NULL OR a.decisao->>'estado'='apoio_pendente' OR a.decisao->>'estado'='rascunho' AND a.intencao_id IS NULL)`,[t.id,this.empresaId,cfg.versao]);return r.rowCount===1;});}
 async reservarMidia(t:TarefaIA,custoCentavos:number) {return this.tx(async tx=>{
  if(!Number.isSafeInteger(custoCentavos)||custoCentavos<1)throw Error('VOZ_ORCAMENTO_INVALIDO');
  const cfg=await travarConfiguracaoTx(tx);
  const a=(await tx.query<{midia_estado:string;configuracao_versao:string;custo_reservado_centavos:string}>(`SELECT midia_estado,configuracao_versao,custo_reservado_centavos FROM atendimento_operacao.agente_tarefa WHERE id=$1 AND empresa_id=$2 AND hash=$3 FOR UPDATE`,[t.id,this.empresaId,hashTarefa(t)])).rows[0];if(a?.midia_estado!=='pendente'||a.configuracao_versao!==cfg.versao||Number(a.custo_reservado_centavos)+custoCentavos>cfg.conteudo.limites.maxCustoCentavos)return false;
  const c=cfg.conteudo;if(c.modo==='desligado')return false;
  const dia=new Date().toISOString().slice(0,10);await tx.query('INSERT INTO atendimento_operacao.agente_orcamento(empresa_id,dia) VALUES($1,$2) ON CONFLICT DO NOTHING',[this.empresaId,dia]);
  const r=await tx.query(`UPDATE atendimento_operacao.agente_orcamento SET reservado_centavos=reservado_centavos+$3 WHERE empresa_id=$1 AND dia=$2 AND reservado_centavos+$3<=$4 RETURNING dia`,[this.empresaId,dia,custoCentavos,limiteDiaEfetivoCentavos(c.custoCentavosDia,this.tetoCentavosDia)]);if(r.rowCount!==1)return false;await tx.query("UPDATE atendimento_operacao.agente_tarefa SET midia_estado='processando',custo_reservado_centavos=custo_reservado_centavos+$2 WHERE id=$1",[t.id,custoCentavos]);return true;
 });}
 async prepararMidia(t:TarefaIA,p:{pergunta:string;midia:NonNullable<TarefaIA['midia']>}) {return this.tx(async tx=>{
  const cfg=await travarConfiguracaoTx(tx);
  // A transcrição fica na mensagem, mesmo se a tarefa já não vale mais: a equipe lê
  // no chat e ela lembra do áudio nas respostas seguintes.
  const transcricao=p.midia.tipo==='audio'&&p.midia.transcricaoConfiavel===true?p.pergunta.trim().slice(0,4000):'';
  if(transcricao){const m=await tx.query(`UPDATE atendimento_operacao.mensagem SET metadados=jsonb_set(metadados,'{transcricao}',to_jsonb($3::text)) WHERE id=$1 AND conversa_id=$2 AND autor='cliente' AND tipo='audio'`,[t.mensagemOrigemId,t.conversaId,transcricao]);if(m.rowCount)await tx.query("SELECT pg_notify('donatella_chat_alterado','1')");}
  const nova={...t,...p,...await classificarMensagemTx(tx,p.pergunta,t.conversaId,t.mensagemOrigemId,t.id)};
  const r=await tx.query(`UPDATE atendimento_operacao.agente_tarefa SET tarefa=$3::jsonb,hash=$4,midia_estado=$5,atualizada_em=now() WHERE id=$1 AND empresa_id=$2 AND decisao IS NULL AND lease IS NULL AND configuracao_versao=$6 RETURNING tarefa`,[t.id,this.empresaId,JSON.stringify(nova),hashTarefa(nova),p.midia.preservada?'concluida':'indisponivel',cfg.versao]);return r.rowCount===1?nova:t;
 });}
 async contextoRecente(t:TarefaIA) {return this.tx(async tx=>{
  // A notificação automática de pedido é a Grazing falando: entra como mensagem da equipe.
  // Áudio transcrito entra pelo que o cliente disse, marcado como áudio.
  const r=await tx.query<{autor:'cliente'|'humano'|'ia';conteudo:string}>(`SELECT CASE WHEN autor='automacao' THEN 'humano' ELSE autor END autor,left(CASE WHEN autor='cliente' AND tipo='audio' AND coalesce(metadados->>'transcricao','')<>'' THEN '(áudio) '||(metadados->>'transcricao') ELSE conteudo END,2000) conteudo FROM atendimento_operacao.mensagem WHERE conversa_id=$1 AND (criada_em,id)<=(SELECT criada_em,id FROM atendimento_operacao.mensagem WHERE id=$2) ORDER BY criada_em DESC,id DESC LIMIT 20`,[t.conversaId,t.mensagemOrigemId]);return r.rows.reverse().map(m=>({autor:m.autor,texto:m.conteudo}));
 });}
 /** Há áudio do cliente sem transcrição entre a última fala da equipe ou da IA e a
  * mensagem desta tarefa? Sem saber o que ele disse, ela não responde só a parte. */
 async audioSemTranscricao(t:TarefaIA) {return this.tx(async tx=>{
  const r=await tx.query<{autor:string;tipo:string;transcrita:boolean}>(`SELECT autor,tipo,coalesce(metadados->>'transcricao','')<>'' transcrita FROM atendimento_operacao.mensagem WHERE conversa_id=$1 AND (criada_em,id)<(SELECT criada_em,id FROM atendimento_operacao.mensagem WHERE id=$2) ORDER BY criada_em DESC,id DESC LIMIT 19`,[t.conversaId,t.mensagemOrigemId]);
  for(const m of r.rows){if(m.autor!=='cliente')return false;if(m.tipo==='audio'&&!m.transcrita)return true;}
  return false;
 });}
 async observar() {return this.tx(async tx=>{
  const r=await tx.query(`SELECT count(*)::int total,count(*) FILTER(WHERE decisao IS NULL)::int pendentes,count(*) FILTER(WHERE decisao->>'estado' IN ('apoio_pendente','aguardando_apoio'))::int apoio,count(*) FILTER(WHERE decisao->>'estado'='rascunho')::int rascunhos,count(*) FILTER(WHERE decisao->>'motivo' IN ('PROVEDOR_OU_LIMITE_INDISPONIVEL','FERRAMENTA_OU_LIMITE_INDISPONIVEL') OR decisao->>'falha'='APOIO_INDISPONIVEL')::int falhas,max(atualizada_em) ultima_atividade_em FROM atendimento_operacao.agente_tarefa WHERE empresa_id=$1`,[this.empresaId]);
  const motivos=await tx.query(`SELECT decisao->>'motivo' motivo,count(*)::int total FROM atendimento_operacao.agente_tarefa WHERE empresa_id=$1 AND decisao->>'estado' IN ('apoio_pendente','aguardando_apoio') AND decisao->>'motivo' ~ '^[A-Z_]{1,100}$' GROUP BY decisao->>'motivo' ORDER BY total DESC LIMIT 10`,[this.empresaId]);return {...r.rows[0],motivos:motivos.rows};
 });}
 /** Chamadas à IA da última semana, da mais nova para a mais antiga, até a última
  * resposta. Só as concluídas: uma chamada em curso não conta como falha. */
 async falhaIA(agora=Date.now()){return this.tx(async tx=>{
  const r=await tx.query<{resultado:ChamadaIARegistrada['resultado'];em:Date;provedor:string;consumo:Record<string,unknown>}>(`SELECT resultado,concluida_em em,provedor,consumo FROM atendimento_operacao.agente_consumo WHERE empresa_id=$1 AND operacao='inferencia' AND concluida_em IS NOT NULL AND concluida_em>now()-interval '7 days' ORDER BY concluida_em DESC,id DESC LIMIT 500`,[this.empresaId]);
  return falhaSeguidaIA(r.rows.map(v=>({resultado:v.resultado,em:v.em,provedor:v.provedor,...(typeof v.consumo?.statusHttp==='number'?{statusHttp:v.consumo.statusHttp}:{}),...(typeof v.consumo?.erroTipo==='string'?{erroTipo:v.consumo.erroTipo}:{}),...(typeof v.consumo?.erroCodigo==='string'?{erroCodigo:v.consumo.erroCodigo}:{})})),agora);
 });}
 async evento(tarefaId:string|null,codigo:string) {if(!/^[A-Z_]{1,100}$/.test(codigo))throw Error('AGENTE_EVENTO_INVALIDO');return this.tx(tx=>tx.query('INSERT INTO atendimento_operacao.agente_evento(id,tarefa_id,codigo) VALUES($1,$2,$3)',[randomUUID(),tarefaId,codigo]));}
 async iniciarInferencia(t:TarefaIA,versao:number,provedor:ProvedorAgente,modelo:string){return this.tx(async tx=>{
  const cfg=await travarConfiguracaoTx(tx);
  const a=(await tx.query<{chamadas:number;configuracao_versao:string;lease_ate:Date|null;decisao:DecisaoIA|null}>('SELECT chamadas,configuracao_versao,lease_ate,decisao FROM atendimento_operacao.agente_tarefa WHERE id=$1 AND empresa_id=$2 AND hash=$3 FOR UPDATE',[t.id,this.empresaId,hashTarefa(t)])).rows[0];
  if(!a||a.chamadas<1||Number(a.configuracao_versao)!==versao||Number(cfg.versao)!==versao||a.decisao||!a.lease_ate||a.lease_ate.getTime()<=Date.now()||(cfg.conteudo.provedor??'anthropic')!==provedor||cfg.conteudo.modelo!==modelo)throw Error('AGENTE_INFERENCIA_SEM_RESERVA');
  if((await tx.query("SELECT 1 FROM atendimento_operacao.agente_consumo WHERE tarefa_id=$1 AND operacao='inferencia' AND (concluida_em IS NULL OR resultado='incerta')",[t.id])).rowCount)throw Error('AGENTE_INFERENCIA_INCERTA_RECONCILIAR');
  const consumo={observado:false};const h=hashConfiguracaoAgente({provedor,modelo,resultado:'incerta',consumo});
  const r=await tx.query("INSERT INTO atendimento_operacao.agente_consumo(id,tarefa_id,empresa_id,configuracao_versao,operacao,chamada,provedor,modelo,resultado,consumo,hash) VALUES($1,$2,$3,$4,'inferencia',$5,$6,$7,'incerta',$8::jsonb,$9) ON CONFLICT(tarefa_id,operacao,chamada) DO NOTHING RETURNING id",[randomUUID(),t.id,this.empresaId,versao,a.chamadas,provedor,modelo,JSON.stringify(consumo),h]);if(r.rowCount!==1)throw Error('AGENTE_INFERENCIA_JA_INICIADA');
 });}
 async registrarConsumo(t:TarefaIA,o:ObservacaoConsumoIA){
  if(!['anthropic','google','openai'].includes(o.provedor)||!['concluida','truncada','incerta','recusada'].includes(o.resultado)||!texto(o.modelo,90)||typeof o.consumo?.observado!=='boolean')throw Error('AGENTE_CONSUMO_INVALIDO');
  const consumo:Record<string,string|number|boolean>={observado:o.consumo.observado};
  for(const k of ['tokensEntrada','tokensSaida','tokensTotal','tokensCacheLeitura','tokensCacheGravacao','tokensRaciocinio','tokensFerramentas'] as const){const v=o.consumo[k];if(v!==undefined){if(!Number.isSafeInteger(v)||v<0||v>1_000_000_000)throw Error('AGENTE_CONSUMO_INVALIDO');consumo[k]=v;}}
  for(const k of ['modeloObservado','respostaId','requisicaoId'] as const){const v=o.consumo[k];if(v!==undefined){if(typeof v!=='string'||!/^[A-Za-z0-9][A-Za-z0-9._:/-]{0,199}$/.test(v))throw Error('AGENTE_CONSUMO_INVALIDO');consumo[k]=v;}}
  // Motivo da falha, sem o texto do erro: status HTTP, tipo e código do provedor.
  if(o.consumo.statusHttp!==undefined){if(!Number.isSafeInteger(o.consumo.statusHttp)||o.consumo.statusHttp<100||o.consumo.statusHttp>599)throw Error('AGENTE_CONSUMO_INVALIDO');consumo.statusHttp=o.consumo.statusHttp;}
  for(const k of ['erroTipo','erroCodigo'] as const){const v=o.consumo[k];if(v!==undefined){if(typeof v!=='string'||!/^[A-Za-z0-9_.:-]{1,80}$/.test(v))throw Error('AGENTE_CONSUMO_INVALIDO');consumo[k]=v;}}
  return this.tx(async tx=>{
   // A reserva permanece mesmo quando a configuração mudou em plena chamada.
   // Metadados do fornecedor são preservados sem conteúdo, prompt ou credencial.
   const a=(await tx.query<{chamadas:number;configuracao_versao:string}>('SELECT chamadas,configuracao_versao FROM atendimento_operacao.agente_tarefa WHERE id=$1 AND empresa_id=$2 AND hash=$3 FOR UPDATE',[t.id,this.empresaId,hashTarefa(t)])).rows[0];if(!a||a.chamadas<1)throw Error('AGENTE_CONSUMO_SEM_RESERVA');
   const h=hashConfiguracaoAgente({provedor:o.provedor,modelo:o.modelo,resultado:o.resultado,consumo});
   const r=await tx.query("UPDATE atendimento_operacao.agente_consumo SET resultado=$4,consumo=$5::jsonb,hash=$6,concluida_em=now() WHERE tarefa_id=$1 AND operacao='inferencia' AND chamada=$2 AND provedor=$3 AND modelo=$7 AND concluida_em IS NULL RETURNING id",[t.id,a.chamadas,o.provedor,o.resultado,JSON.stringify(consumo),h,o.modelo]);
   if(!r.rowCount){const antiga=(await tx.query<{hash:string}>("SELECT hash FROM atendimento_operacao.agente_consumo WHERE tarefa_id=$1 AND operacao='inferencia' AND chamada=$2",[t.id,a.chamadas])).rows[0];if(antiga?.hash!==h)throw Error('AGENTE_CONSUMO_DIVERGENTE');}
   else await devolverReservaNaoGastaTx(tx,this.empresaId,(r.rows[0] as {id:string}).id,a.configuracao_versao,o);
  });
 }
 async registrarConsumoVoz(t:TarefaIA,o:ObservacaoConsumoVoz){
  if(!['transcricao','sintese'].includes(o.operacao)||o.provedor!=='elevenlabs'||!['concluida','incerta','recusada'].includes(o.resultado)||!texto(o.modelo,90)||typeof o.consumo?.observado!=='boolean')throw Error('AGENTE_CONSUMO_VOZ_INVALIDO');
  const consumo:Record<string,string|number|boolean>={observado:o.consumo.observado};
  for(const k of ['duracaoEntradaMs','caracteresEntrada','caracteresCobrados'] as const){const v=o.consumo[k];if(v!==undefined){if(!Number.isFinite(v)||v<0||v>10_000_000||k==='caracteresEntrada'&&!Number.isSafeInteger(v))throw Error('AGENTE_CONSUMO_VOZ_INVALIDO');consumo[k]=v;}}
  for(const k of ['requisicaoId','rastreioId'] as const){const v=o.consumo[k];if(v!==undefined){if(typeof v!=='string'||!/^[A-Za-z0-9][A-Za-z0-9._:/-]{0,199}$/.test(v))throw Error('AGENTE_CONSUMO_VOZ_INVALIDO');consumo[k]=v;}}
  return this.tx(async tx=>{
   const a=(await tx.query<{configuracao_versao:string;midia_estado:string;resposta_audio_estado:string}>('SELECT configuracao_versao,midia_estado,resposta_audio_estado FROM atendimento_operacao.agente_tarefa WHERE id=$1 AND empresa_id=$2 FOR UPDATE',[t.id,this.empresaId])).rows[0];if(!a||(o.operacao==='transcricao'?a.midia_estado:a.resposta_audio_estado)!=='processando')throw Error('AGENTE_CONSUMO_VOZ_SEM_RESERVA');
   const h=hashConfiguracaoAgente({...o,consumo});const r=await tx.query('INSERT INTO atendimento_operacao.agente_consumo(id,tarefa_id,empresa_id,configuracao_versao,operacao,chamada,provedor,modelo,resultado,consumo,hash,concluida_em) VALUES($1,$2,$3,$4,$5,1,$6,$7,$8,$9::jsonb,$10,now()) ON CONFLICT(tarefa_id,operacao,chamada) DO NOTHING RETURNING id',[randomUUID(),t.id,this.empresaId,a.configuracao_versao,o.operacao,o.provedor,o.modelo,o.resultado,JSON.stringify(consumo),h]);
   if(!r.rowCount){const antiga=(await tx.query<{hash:string}>('SELECT hash FROM atendimento_operacao.agente_consumo WHERE tarefa_id=$1 AND operacao=$2 AND chamada=1',[t.id,o.operacao])).rows[0];if(antiga?.hash!==h)throw Error('AGENTE_CONSUMO_VOZ_DIVERGENTE');}
  });
 }
}
