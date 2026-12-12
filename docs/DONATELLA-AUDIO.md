# Donatella entende áudio — 12/12/2026

## Objetivo e critérios

Cliente manda áudio no WhatsApp e a Donatella responde, em texto, ao que ele disse. Antes, todo áudio ia para a equipe com o motivo "Mídia que ela não conseguiu ler".

- [x] A ElevenLabs transcreve o áudio em português (`scribe_v1`). A transcrição vira a pergunta e passa pelas mesmas regras de uma mensagem escrita.
- [x] No modo painel, a transcrição só liga com `voz.transcricaoHabilitada=true` no `operacao.json`. Sem a chave, nada muda: o áudio vai para a equipe.
- [x] Áudio de até 3 minutos. Mais longo, em formato sem duração conferida (só Ogg Opus e WAV) ou com falha na transcrição vai para a equipe, com o arquivo preservado.
- [x] Cada áudio reserva 2 centavos de dólar do limite do dia. A ElevenLabs cobra cerca de US$ 0,20 por hora de áudio; 2 centavos cobrem 3 minutos mesmo no preço antigo, de US$ 0,40. A reserva do áudio soma ao limite da tarefa, para não tirar uma chamada do modelo.
- [x] A transcrição fica na mensagem (`metadados.transcricao`). A equipe lê embaixo do player no chat, e ela entra no histórico das respostas seguintes, marcada como "(áudio)".
- [x] Mensagem nova do cliente durante a transcrição não cancela a transcrição: ela termina, fica guardada, e a resposta seguinte leva o áudio em conta.
- [x] Dois áudios seguidos: se sobrou um áudio do cliente sem transcrição depois da última fala da equipe ou da IA, ela não responde só a parte. A conversa vai para a equipe, com o mesmo motivo de mídia.
- [x] Respostas em áudio continuam desligadas (`voz.sinteseHabilitada`, à parte).
- [x] Saúde da Donatella, no painel, diz se ela transcreve áudios. `/operacao/saude` mostra `transcricaoAudio`.

## Contrato e operação

Sem SQL. Para ligar na VPS, no `operacao.json`:

```json
{"voz":{"apiKey":"<chave da ElevenLabs>","sinteseHabilitada":false,"transcricaoHabilitada":true}}
```

Depois de publicar, `GET /operacao/saude` deve trazer `"transcricaoAudio":true`. Para desligar, `transcricaoHabilitada:false` (ou remover) e reiniciar o serviço.

A chave precisa ter crédito na ElevenLabs. Com a chave recusada ou sem crédito, cada áudio vai para a equipe, como hoje, e o consumo fica em `agente_consumo` com `operacao='transcricao'` e `resultado='recusada'`.

## Provas

- Testes de unidade: chave do modo painel, reserva de 2 centavos, 3 minutos aceitos e 3 minutos e 1 quadro recusados antes da chamada, espera de 30 s, transcrição no chat só para áudio do cliente, limite da tarefa com a reserva do áudio e três cenários do orquestrador (áudio anterior sem transcrição, falha ao conferir e áudio transcrito).
- Prova PostgreSQL isolada `testes/atendimento/audio-transcricao-banco.ts`: 51 verificações, com ElevenLabs e modelo falsos e sem rede. Cobre áudio respondido com a transcrição como pergunta, salva e no chat; reserva de 2 + 1 centavos; dois áudios seguidos indo para a equipe; mensagem nova durante a transcrição; e transcrição desligada sem chamada nem reserva.
- As outras provas de banco dão o mesmo resultado da main.
- Painel fictício conferido no navegador: áudio com transcrição na conversa do Rafael, temas claro e escuro.
