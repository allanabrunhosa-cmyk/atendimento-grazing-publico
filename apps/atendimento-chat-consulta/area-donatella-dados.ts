import type {SkillOperacao} from './operacao-api';
import type {CandidatoConhecimento,CategoriaConhecimento,VersaoConhecimento} from '../../src/lib/atendimento/duvidas-aprendizagem';

/** Nomes em português do que a tela mostra no lugar dos identificadores do
 * servidor. A tela só traduz: escopo, ferramentas e categorias continuam
 * gravados com os mesmos valores. */

export type AbaDonatella='visao'|'skills'|'conhecimento'|'ajustes';
export const ABAS_DONATELLA:{id:AbaDonatella;nome:string}[]=[{id:'visao',nome:'Visão geral'},{id:'skills',nome:'Skills'},{id:'conhecimento',nome:'Conhecimento'},{id:'ajustes',nome:'Ajustes'}];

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
 const conhecido=MOTIVOS[codigo];if(conhecido)return conhecido;
 const t=codigo.replaceAll('_',' ').toLocaleLowerCase('pt-BR');
 return t.charAt(0).toLocaleUpperCase('pt-BR')+t.slice(1);
}
