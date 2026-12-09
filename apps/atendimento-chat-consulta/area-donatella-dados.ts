import type {SkillOperacao} from './operacao-api';
import {ROTULOS_VETO} from '../../src/lib/atendimento/vetos-rotulos';
import type {CandidatoConhecimento,CasoDuvida,CategoriaConhecimento,VersaoConhecimento} from '../../src/lib/atendimento/duvidas-aprendizagem';

/** Nomes em português do que a tela mostra no lugar dos identificadores do
 * servidor. A tela só traduz: escopo, ferramentas e categorias continuam
 * gravados com os mesmos valores. */

export type AbaDonatella='visao'|'duvidas'|'skills'|'conhecimento'|'ajustes';
export const ABAS_DONATELLA:{id:AbaDonatella;nome:string}[]=[{id:'visao',nome:'Visão geral'},{id:'duvidas',nome:'Dúvidas'},{id:'skills',nome:'Skills'},{id:'conhecimento',nome:'Conhecimento'},{id:'ajustes',nome:'Ajustes'}];

/** Assuntos que o servidor reconhece na mensagem do cliente (TemaIA). */
export const TEMAS_SKILL=[
 {id:'produto',rotulo:'produtos'},
 {id:'preco',rotulo:'preço'},
 {id:'estoque',rotulo:'disponibilidade'},
 {id:'frete',rotulo:'entrega e frete'},
 {id:'agenda',rotulo:'agenda'},
 {id:'pedido',rotulo:'pedido já feito'},
 {id:'procedimento',rotulo:'dúvidas gerais'},
 {id:'alergia',rotulo:'alergia'},
 {id:'excecao',rotulo:'exceções'},
] as const;

/** Ferramentas permitidas pelo servidor (FERRAMENTAS_SKILLS_AGENTE). */
export const FERRAMENTAS_SKILL=[
 {id:'search_products',rotulo:'Catálogo do site'},
 {id:'consultar_conhecimento',rotulo:'Conhecimento aprovado'},
 {id:'delivery_conditions',rotulo:'Condições de entrega'},
 {id:'get_order',rotulo:'Pedido do cliente'},
 {id:'available_slots',rotulo:'Horários livres'},
 {id:'solicitar_apoio',rotulo:'Chamar a equipe'},
] as const;

/** Quantas regras numeradas o texto tem, para o resumo do cartão. */
export const contarRegras=(texto:string)=>(texto.match(/^\s*\d+[.)]\s/gm)??[]).length;
export const rotuloTema=(id:string)=>TEMAS_SKILL.find(t=>t.id===id)?.rotulo??id;
export const rotuloFerramenta=(id:string)=>FERRAMENTAS_SKILL.find(f=>f.id===id)?.rotulo??id;

/** Skill que só encaminha para pessoas fica no grupo "Quando chamar alguém". */
export const skillDeEscalacao=(s:SkillOperacao)=>s.ferramentas.length>0&&s.ferramentas.every(f=>f==='solicitar_apoio');

/** Etiqueta curta do cartão, pelo assunto principal da skill. */
export function etiquetaSkill(s:SkillOperacao){
 if(skillDeEscalacao(s))return 'Escalação';
 const tem=(...t:string[])=>t.some(v=>s.escopo.includes(v));
 if(tem('pedido'))return 'Pós-venda';
 if(tem('frete')||s.ferramentas.includes('delivery_conditions'))return 'Entrega';
 if(tem('agenda'))return 'Agenda';
 if(tem('produto','preco','estoque'))return 'Venda';
 if(tem('procedimento'))return 'Dúvidas';
 return 'Skill';
}

/** Primeira frase das instruções, para o cartão. */
export function resumoSkill(texto:string,max=96){
 const limpo=texto.replace(/\s+/g,' ').trim(),frase=limpo.match(/^.+?[.!?](?=\s|$)/)?.[0]??limpo;
 return frase.length>max?frase.slice(0,max-1).trimEnd()+'…':frase;
}

export type SituacaoConhecimento='em_uso'|'revisar'|'futuro'|'vencido'|'recusado'|'arquivado'|'substituido';
export const ROTULO_SITUACAO:Record<SituacaoConhecimento,string>={em_uso:'Em uso',revisar:'Para revisar',futuro:'Ainda não vale',vencido:'Vencido',recusado:'Descartado',arquivado:'Arquivado',substituido:'Substituído'};

export const versaoAtual=(c:CandidatoConhecimento):VersaoConhecimento|undefined=>c.versoes.at(-1);

/** Mesma regra do servidor: só versão aprovada e dentro da vigência orienta a Donatella. */
export function situacaoConhecimento(v:VersaoConhecimento,agora:number):SituacaoConhecimento{
 if(v.estado==='pendente')return 'revisar';
 if(v.estado==='rejeitado')return 'recusado';
 if(v.estado==='expirado')return 'arquivado';
 if(v.estado==='substituido')return 'substituido';
 if(Date.parse(v.vigenteAte)<=agora)return 'vencido';
 return Date.parse(v.vigenteDe)>agora?'futuro':'em_uso';
}

export type AssuntoConhecimento={id:CategoriaConhecimento;nome:string;descricao:string;sempre:boolean};
/** As categorias existentes viram os assuntos da biblioteca. As três oficiais
 * aparecem sempre; as outras só quando têm itens. */
export const ASSUNTOS_CONHECIMENTO:AssuntoConhecimento[]=[
 {id:'produto',nome:'Produtos e cardápio',descricao:'Tábuas, tamanhos, composições e o que vai em cada uma.',sempre:true},
 {id:'procedimento',nome:'Como funciona',descricao:'Pedido, pagamento, entrega, retirada e atendimento.',sempre:true},
 {id:'politica',nome:'Regras e políticas',descricao:'Trocas, cancelamento, prazos e limites.',sempre:true},
 {id:'seguranca_alimentar',nome:'Alergias e ingredientes',descricao:'Cuidado redobrado: só fonte oficial.',sempre:false},
 {id:'preferencia',nome:'Preferências de clientes',descricao:'O que um cliente já contou que prefere.',sempre:false},
 {id:'excecao',nome:'Exceções',descricao:'Casos fora da regra combinados com a equipe.',sempre:false},
 {id:'comercial_mutavel',nome:'Preços e condições que mudam',descricao:'Não podem ser aprovados: vêm do catálogo.',sempre:false},
];
export const nomeAssunto=(id:string)=>ASSUNTOS_CONHECIMENTO.find(a=>a.id===id)?.nome??id;

export const ROTULO_ESCOPO:Record<string,string>={oficial:'Vale para todos',cliente:'Só para um cliente',conversa:'Só para uma conversa',candidato:'Sugestão'};

/** Por que o servidor recusaria a aprovação desta versão. Vazio quando pode aprovar. */
export function bloqueioAprovacao(v:VersaoConhecimento,agora:number){
 if(v.categoria==='comercial_mutavel')return 'Preço e condição que mudam não entram no conhecimento: a Donatella lê do catálogo.';
 if(v.categoria==='seguranca_alimentar'&&v.escopo!=='oficial')return 'Alergia e ingrediente só valem como fonte oficial, para todos os clientes.';
 if(Date.parse(v.vigenteAte)<=agora)return 'A vigência já terminou. Edite a resposta para criar uma versão nova.';
 return '';
}

/** Mesmo critério de `consultarConhecimentoRelevante`: o assunto da mensagem
 * dá preferência ao conhecimento cujo texto ou categoria o contém. O servidor
 * ainda pode usar qualquer outro item aprovado que combine com a pergunta. */
const normalizar=(s:string)=>s.normalize('NFKC').trim().replace(/\s+/g,' ').toLocaleLowerCase('pt-BR');
export function preferidoPelaSkill(s:Pick<SkillOperacao,'escopo'>,v:Pick<VersaoConhecimento,'pergunta'|'resposta'|'categoria'>){
 const alvo=normalizar(v.pergunta+' '+v.resposta+' '+v.categoria);
 return s.escopo.some(t=>alvo.includes(normalizar(t)));
}

/** Motivos de encaminhamento, com os mesmos rótulos dos chamados
 * (operacao-chamado-humano). Os outros aparecem humanizados. */
const MOTIVOS:Record<string,string>={
 FONTE_INSUFICIENTE:'Faltou informação no conhecimento',
 SEM_FONTE_VIGENTE:'Faltou informação no conhecimento',
 PROVEDOR_SOLICITOU_APOIO:'A Donatella pediu ajuda',
 RESPOSTA_SEM_FUNDAMENTO:'Resposta sem base suficiente',
 RESPOSTA_REDIGIDA_SEM_FUNDAMENTO:'Resposta sem base suficiente',
 RESPOSTA_TRUNCADA:'Resposta longa demais',
 FONTES_CONFLITANTES:'Informações em conflito',
 PEDIDO_CORPORATIVO:'Pedido corporativo',
 ORCAMENTO:'Orçamento',
 DIFICULDADE_NO_SITE:'Não consegue pedir pelo site',
 HUMANO_SOLICITADO:'Cliente pediu um atendente',
 REVISAO_HUMANA_OBRIGATORIA:'Alergia, reembolso ou desconto',
 MIDIA_SEM_EVIDENCIA_CONFIAVEL:'Áudio ou imagem que ela não leu',
 PROVEDOR_OU_LIMITE_INDISPONIVEL:'Limite do dia ou IA indisponível',
 FERRAMENTA_OU_LIMITE_INDISPONIVEL:'Consulta ou limite indisponível',
};
export function rotuloMotivo(codigo:string){
 const conhecido=MOTIVOS[codigo]??ROTULOS_VETO[codigo];if(conhecido)return conhecido;
 const t=codigo.replaceAll('_',' ').toLocaleLowerCase('pt-BR');
 return t.charAt(0).toLocaleUpperCase('pt-BR')+t.slice(1);
}

/* ---------- Dúvidas ----------
 * Quem responde só escreve a resposta. Escopo, assunto e validade do que fica
 * guardado saem daqui, com as mesmas regras que o servidor aplica. */

/** Até 24 h o cliente ainda pode estar esperando (mesmo prazo das dúvidas ao consultor). */
export const JANELA_DUVIDA_MS=24*3600000;
/** Mesmo prazo das respostas guardadas pelo WhatsApp (VALIDADE_CONHECIMENTO_CONSULTOR_MS). */
export const VALIDADE_PADRAO_MS=183*86400000;

export type GrupoDuvida='esperando'|'respondida'|'antiga'|'fechada';
export function grupoDuvida(c:Pick<CasoDuvida,'estado'|'resposta'|'criadaEm'>,agora:number):GrupoDuvida{
 if(c.resposta)return 'respondida';
 if(c.estado==='encerrada'||c.estado==='expirada')return 'fechada';
 return Date.parse(c.criadaEm)>agora-JANELA_DUVIDA_MS?'esperando':'antiga';
}

/** Dúvida recente cuja conversa a Donatella segura à espera da resposta (a faixa do Chat).
 * Com a equipe já na conversa, ela não espera ninguém: serve só para ensinar. Sem a
 * leitura da faixa (`null`), toda dúvida recente conta, como antes. */
export function esperaResposta(c:Pick<CasoDuvida,'estado'|'resposta'|'criadaEm'|'conversaId'>,agora:number,esperam:ReadonlySet<string>|null):boolean{
 return grupoDuvida(c,agora)==='esperando'&&(!esperam||esperam.has(c.conversaId));
}

/** A equipe já respondeu o cliente na conversa e nada foi guardado: o painel propõe
 * guardar a resposta dela. A dúvida que a Donatella ainda segura fica de fora: lá a
 * resposta vai para o cliente. */
export function propostaDaEquipe(c:Pick<CasoDuvida,'estado'|'resposta'|'criadaEm'|'conversaId'>&{respostaEquipe?:{texto:string}},agora:number,esperam:ReadonlySet<string>|null):boolean{
 const g=grupoDuvida(c,agora);
 return !!c.respostaEquipe?.texto.trim()&&(g==='antiga'||g==='esperando'&&!esperaResposta(c,agora,esperam));
}

const SAUDACAO=/^(?:\s*(?:ol[aá]+|oi+|opa|e a[ií]|bom dia|boa tarde|boa noite|tudo bem|tudo bom|td bem|como vai)(?![\p{L}\p{N}])[\s,!.?…;:-]*)+/iu;
const SAUDACAO_RESPOSTA=/^(?:\s*(?:ol[aá]+|oi+|bom dia|boa tarde|boa noite)\s*[!,.]+\s*)+/iu;
/** O servidor guarda a pergunta em minúsculas (é assim que ele compara repetidas); a tela mostra com a primeira maiúscula. */
export const primeiraMaiuscula=(s:string)=>s.charAt(0).toLocaleUpperCase('pt-BR')+s.slice(1);
/** Pergunta como fica guardada: sem saudação, com maiúscula e ponto de interrogação.
 * Dúvida com várias mensagens (uma por linha) vira uma frase por mensagem. */
export function perguntaLimpa(texto:string){
 const linhas=texto.split('\n').map(l=>l.replace(/\s+/g,' ').trim()).filter(Boolean);
 const original=linhas.map((l,i)=>i<linhas.length-1&&!/[?!.…,;:]$/.test(l)?l+'.':l).join(' '),t=original.replace(SAUDACAO,'').trim()||original;
 return primeiraMaiuscula(/[?!.…]$/.test(t)?t:t+'?');
}
/** Resposta como fica guardada: tira só a saudação solta do começo ("Olá!", "Bom dia,"). */
export function respostaLimpa(texto:string){
 const t=texto.trim(),sem=t.replace(SAUDACAO_RESPOSTA,'').trim();
 return sem?primeiraMaiuscula(sem):t;
}

/** O servidor grava o assunto da mensagem no contexto do caso ("Tema: procedimento."). */
export const temaDaDuvida=(c:Pick<CasoDuvida,'contextoFactual'>)=>c.contextoFactual.match(/Tema:\s*([a-z_]+)/i)?.[1]?.toLowerCase()??'';
/** Mesma regra das respostas guardadas pelo WhatsApp (propostaConhecimento). */
export const categoriaDaDuvida=(tema:string):CategoriaConhecimento=>tema==='produto'?'produto':tema==='alergia'?'seguranca_alimentar':'procedimento';

/** Primeira data citada no texto (31/12, 31/12/26, 31/12/2026). Sem ano, vale a
 * próxima vez que a data acontece. */
export function dataCitada(texto:string,agora:number):Date|null{
 const m=texto.match(/(?<!\d)(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?(?!\d)/);if(!m)return null;
 const dia=Number(m[1]),mes=Number(m[2]),hoje=new Date(agora);
 let ano=m[3]?Number(m[3].length===2?'20'+m[3]:m[3]):hoje.getFullYear();
 const montar=()=>new Date(ano,mes-1,dia);let d=montar();
 if(d.getDate()!==dia||d.getMonth()!==mes-1)return null;
 if(!m[3]&&new Date(ano,mes-1,dia+1).getTime()<=agora){ano++;d=montar();}
 return d;
}
/** Resposta sobre uma data vale até o dia seguinte a ela; as outras, 6 meses. */
export function validadeSugerida(pergunta:string,agora:number):{ate:Date;data:Date|null}{
 const d=dataCitada(pergunta,agora);
 if(d&&new Date(d.getFullYear(),d.getMonth(),d.getDate()+1).getTime()>agora)return {ate:new Date(d.getFullYear(),d.getMonth(),d.getDate()+1),data:d};
 return {ate:new Date(agora+VALIDADE_PADRAO_MS),data:null};
}

/** Mesmo critério de `possuiDadosPessoais` no servidor: e-mail, telefone ou CPF. */
export const temDadosPessoais=(s:string)=>/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}|(?:\+?55\s*)?\(?\d{2}\)?[\s.-]*\d{4,5}[\s.-]*\d{4}|\d{3}\.?\d{3}\.?\d{3}-?\d{2}/.test(s);
/** "Sim", "ok"… sozinhos não viram conhecimento (CONHECIMENTO_CONFIRMACAO_TRIVIAL). */
export const respostaTrivial=(s:string)=>/^(sim|não|nao|ok|certo|confirmado|pode)[.!]?$/i.test(s.trim());

/** O que ficou guardado a partir desta dúvida: a versão criada por ela ou a
 * que ela atualizou (o código do caso fica no motivo da revisão). */
export function guardadoDaDuvida(c:Pick<CasoDuvida,'id'|'codigo'>,candidatos:CandidatoConhecimento[]){
 return candidatos.find(k=>k.versoes.some(v=>v.fonteCasoId===c.id||!!v.motivoRevisao?.includes(c.codigo)));
}

/** Respostas dadas nos últimos 7 dias, venham do painel ou do WhatsApp, e quantas viraram conhecimento. */
export function numerosDuvidas7d(casos:Pick<CasoDuvida,'id'|'codigo'|'resposta'>[],candidatos:CandidatoConhecimento[],agora:number){
 const respondidas=casos.filter(c=>{const t=Date.parse(c.resposta?.recebidaEm??'');return Number.isFinite(t)&&agora-t<=7*24*3600000;});
 return {respondidas:respondidas.length,guardadas:respondidas.filter(c=>guardadoDaDuvida(c,candidatos)).length};
}

const PALAVRAS_VAZIAS=new Set(['para','pra','pro','com','como','que','qual','quais','voces','tem','uma','uns','umas','dos','das','nos','nas','por','sem','mais','muito','sobre','fazer','faz','pode','posso','gostaria','queria','saber','vcs','ola','bom','dia','boa','tarde','noite','oi']);
const palavras=(s:string)=>new Set(s.normalize('NFD').replace(/\p{M}/gu,'').toLocaleLowerCase('pt-BR').replace(/[^\p{L}\p{N}/]+/gu,' ').split(' ').filter(p=>p.length>=3&&!PALAVRAS_VAZIAS.has(p)));
/** Item em uso cuja pergunta é parecida, para oferecer atualizar em vez de duplicar. */
export function parecidoNoConhecimento(pergunta:string,candidatos:CandidatoConhecimento[],agora:number){
 const alvo=palavras(pergunta);if(alvo.size<2)return null;
 let melhor:{c:CandidatoConhecimento;v:VersaoConhecimento;nota:number}|null=null;
 for(const c of candidatos){const v=versaoAtual(c);if(!v||situacaoConhecimento(v,agora)!=='em_uso')continue;
  const outra=palavras(v.pergunta),comuns=[...alvo].filter(p=>outra.has(p)).length,nota=2*comuns/(alvo.size+outra.size);
  if(comuns>=2&&nota>=0.5&&(!melhor||nota>melhor.nota))melhor={c,v,nota};}
 return melhor;
}
