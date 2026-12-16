/** Projeções públicas de consulta. Não contêm credenciais, dados pessoais,
 * descrições brutas da loja ou autorização para alterar pedidos. */
export type PrecoSiteComercial={moeda:string;valor:string;ate?:string;tipo:'fixo'|'a_partir'|'faixa'};
export type OfertaSiteComercial={produtoId:number;variacaoId:number|null;sku:string;url:string;imagemUrl:string|null;tipo:'simples'|'variavel'|'variacao';preco:PrecoSiteComercial|null;compravel:boolean;disponibilidade:string|null;consultadoEm:string};
export type ProdutoComercial={hubId:string;nome:string;especificacao:string;motivo:string;fonteHub:{id:string;versao:string|null;consultadoEm:string};vinculo:{estado:'confirmado'|'pendente'|'ambiguo'|'divergente';motivo:string|null};oferta:OfertaSiteComercial|null;
/** Por que o produto foi escolhido quando nenhuma opção atende o grupo. */
grupo?:{tipo:'composicao';pessoas:number;quantidade:number}|{tipo:'proxima';unidades:number;capacidade:number}};
export type ProdutosComerciaisResposta={produtos:ProdutoComercial[];consultadoEm:string;avisos:string[];mais:boolean};
export type PedidoSiteComercial={numero:string;data:string;status:{codigo:string;rotulo:string;interpretacao:string|null};itens:{nome:string;quantidade:number}[];modalidadeEntrega:'entrega'|'retirada'|'nao_informada';agendamento:string|null;rastreio:string|null;consultadoEm:string};
export type PedidosComerciaisResposta={estado:'consultado'|'verificacao_necessaria'|'indisponivel';pedidos:PedidoSiteComercial[];consultadoEm:string|null;mensagem:string|null};
export type StatusComercial={estado:'conectado'|'parcial'|'indisponivel'|'nao_configurado';ultimoSucessoEm:string|null;ultimaTentativaEm:string|null;vinculosPendentes:number;produtosVinculados:number;detalhe:string|null};
/** Histórico do cliente: pedidos do site feitos com o telefone do WhatsApp da conversa.
 * `resumo` conta só compra; `pedidos` traz os mais recentes, inclusive os que não viraram compra. */
export type PedidoHistoricoCliente={numero:string;data:string;status:string;compra:boolean;valor:string|null;agendamento:string|null;itens:{nome:string;quantidade:number}[]};
export type HistoricoClienteResposta={estado:'consultado'|'sem_telefone';resumo:{pedidos:number;total:string;desde:string|null};maisComprados:{nome:string;pedidos:number}[];levaJunto:string[];pedidos:PedidoHistoricoCliente[];totalPedidos:number;/** Só os pedidos mais recentes entraram na conta. */parcial:boolean;/** Última conferência com a loja; nula enquanto a carga inicial não terminou. */conferidoEm:string|null};
