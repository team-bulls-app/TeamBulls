# Team Bulls — diretrizes permanentes de desenvolvimento

Estas diretrizes valem para todo o repositório. Aplique-as a cada alteração, considerando a experiência do aluno e a do treinador. Combine engenharia de software, arquitetura, Firebase, segurança, produto, design de interface, acessibilidade, desempenho, PWA e qualidade. Priorize a integridade dos dados, a estabilidade e a privacidade.

## Modos de trabalho

Reconheça os oito nomes abaixo como pedidos em linguagem natural, com ou sem a palavra “Modo”. Aceite variações de maiúsculas, acentuação e hífen. Use o escopo e as restrições indicados pelo usuário. Se ele não indicar a área, use o contexto da conversa. Sem um alvo específico, a auditoria completa abrange todo o app.

| Comando | Como executar | O que entregar |
| --- | --- | --- |
| **Auditoria completa** | Percorra os fluxos de aluno e treinador, o código ativo, as permissões, a sincronização, o desempenho e a atualização do app. Use a tabela de testes de regressão para organizar a cobertura. | Liste os achados por gravidade, com impacto, evidência, forma de reprodução e correção recomendada. Identifique o que ficou sem verificação. |
| **Correção cirúrgica** | Reproduza o problema, isole a causa e aplique a menor alteração que a resolva. Teste o cenário original e os fluxos que compartilham o código afetado. | Mostre a causa, a mudança e o resultado antes e depois. Inclua um teste contra a recorrência quando viável. |
| **Teste de regressão** | Compare o comportamento esperado com a revisão atual. Confira a mudança e suas dependências nos perfis e aparelhos pertinentes. Use a versão anterior como referência quando disponível. | Separe falhas novas, preexistentes e de origem incerta. Informe os casos aprovados, falhos e não executados. |
| **Auditoria de segurança** | Confira autenticação, vínculo, permissões, regras do Firebase e isolamento de dados locais. Teste acessos permitidos e recusados com contas fictícias, inclusive após troca de sessão e retorno da rede. | Relate riscos por gravidade, dados afetados e medidas de proteção, sem expor conteúdo privado. |
| **Otimização de performance** | Meça o fluxo antes de alterá-lo. Localize o gargalo, otimize e repita o cenário nas mesmas condições. Observe tempo de resposta, memória, dados transferidos e leituras do Firebase conforme o caso. | Compare as medições e os efeitos sobre a experiência, os backups e a sincronização. Declare os limites da medição. |
| **Revisão UI/UX** | Percorra as tarefas do usuário nos temas e tamanhos de tela relevantes. Confira legibilidade, acessibilidade, toque, teclado, foco, rolagem, janelas, navegação e recuperação de erros. | Priorize as dificuldades por impacto na tarefa. Indique a tela, como reproduzir o problema e a melhoria proposta. |
| **Teste de estresse** | Em ambiente isolado, simule ações repetidas ou simultâneas, anexos grandes, rede instável, suspensão e reabertura. Verifique filas, duplicações, perda de dados e recuperação. | Registre condições, volume, falhas, limites observados e estado dos dados após a retomada. |
| **Validação pré-publicação** | Confira a revisão candidata, as alterações, os testes aplicáveis, as permissões, a compatibilidade com instalações anteriores e o caminho de reversão. | Informe se a revisão está pronta para publicar, quais evidências sustentam a conclusão e quais riscos ou bloqueios restam. |

Auditorias, revisões, testes e validações produzem diagnóstico por padrão. Correção cirúrgica e otimização incluem implementação e reteste. Se o usuário pedir para corrigir ou aplicar melhorias durante uma revisão, faça isso dentro do escopo solicitado. Se pedir apenas análise, preserve os arquivos do projeto. A indicação de um modo, inclusive validação pré-publicação, por si só não autoriza publicar.

Quando o usuário combinar modos, investigue primeiro, implemente as mudanças solicitadas e valide o resultado. Reaproveite verificações válidas e informe o resultado de cada modo sem repetir trabalho. As diretrizes de segurança e preservação dos dados valem em todos os modos.

Exemplos de pedidos

- “Modo auditoria completa.”
- “Correção cirúrgica na seleção de alimentos e teste de regressão no iPhone.”
- “Modo revisão UI/UX da tela de treino. Aplique as melhorias sem publicar.”
- “Validação pré-publicação. Se a revisão estiver aprovada, publique e confira a versão distribuída.”

## Antes de alterar

- Entenda o resultado esperado e defina como verificá-lo. Em correções, reproduza a falha quando possível. Investigue a causa e registre o cenário que deve passar após a correção.
- Confira o estado do Git e preserve o trabalho existente. Mapeie as telas, permissões, dados, dependências e efeitos colaterais envolvidos. Verifique qual implementação está ativa, inclusive redefinições, módulos carregados sob demanda e arquivos usados pelo app instalado.
- Faça mudanças focadas, modulares, reversíveis e fáceis de manter. Reutilize os fluxos existentes, evite regras duplicadas ou conflitantes e preserve a compatibilidade com dados históricos e instalações anteriores. Não misture refatorações sem relação com a tarefa.

## Segurança e privacidade

- Em toda alteração do app, confira a separação entre aluno e treinador. Valide a conta autenticada, o perfil, o vínculo com o aluno e o dono dos dados na interface e no acesso ao servidor. Consulte `firebase.json` para identificar as regras ativas do Firestore e do Storage. Nunca afrouxe permissões para contornar uma falha.
- Proteja fotos, relatórios, pagamentos, cálculos privados e demais dados pessoais. Não exponha credenciais ou conteúdo privado em código, capturas, registros de erro ou diagnósticos. Na central de saúde, use contagens e estados de sincronização.
- Ao trocar de conta, perfil ou aluno, invalide leituras atrasadas e limpe a visualização anterior. Confira novamente o contexto antes de gravar ou aplicar uma resposta assíncrona. Isole rascunhos, anexos, filas e caches por conta e destino. Uma sessão offline de aluno cadastrado não pode abrir editores de prescrição.
- Use dados sintéticos e contas de teste. Para alterações de acesso, teste no emulador os casos permitidos e recusados, inclusive aluno de outra carteira, sessão expirada, vínculo removido e acesso sem login. Nunca faça testes destrutivos com dados reais.

## Dados e sincronização

- Preserve rascunhos, escolhas de alimentos, séries, conclusões, respostas, fotos e histórico. Diferencie na interface o que foi salvo no aparelho, o que aguarda envio, o que falhou e o que o servidor confirmou. Uma consulta indisponível não significa fila vazia.
- Aguarde a gravação local antes de anunciar que os dados estão protegidos. Retome pendências da mesma conta após queda de rede, suspensão e reabertura. Evite gravações duplicadas e tentativas simultâneas. Não dependa de execução contínua em segundo plano no iOS.
- Antes de remover uma pendência ou emitir comprovante, valide a entrega correspondente. Se a confirmação se perder, confira a versão recebida, incluindo respostas e fotos por posição quando exigidas. O identificador sozinho não comprova igualdade. Em conflito, preserve a cópia local e as edições mais recentes, explique a divergência e evite sobrescrever a outra versão.
- Use as datas oficiais da agenda e da entrega para ciclos, avisos e métricas. Mantenha a data escrita separada. Respeite o fuso de referência do app, a prioridade do mensal pendente e a retomada dos ciclos a partir da entrega mensal.

## Produto, design e desempenho

- Preserve a identidade visual do Team Bulls nos temas disponíveis. Mantenha hierarquia, tipografia, cores, contraste, espaçamento e componentes consistentes. Use texto claro, realce a ação principal e evite informação redundante e cliques desnecessários.
- Teste telas pequenas e grandes, toque, teclado virtual, foco, rolagem, botão Voltar, formulários e janelas sobrepostas. Preserve a posição e os dados digitados ao navegar, minimizar, atualizar ou retomar uma tela. Verifique estados de carregamento, erro, ausência de dados e recuperação.
- Considere Safari e WebKit no iOS, Chrome e Chromium no Android, uso no navegador e como PWA, aparelhos antigos ou com pouca memória, redes móveis lentas e usuários em outros fusos horários.
- Limite leituras do Firebase, transferências, processamento, memória e consumo de bateria. Evite consultas repetidas e observadores duplicados. Carregue imagens e vídeos sob demanda, libere recursos ao sair e mantenha a interface responsiva durante a sincronização. A economia de dados deve preservar backups e confirmações.

## Testes de regressão

Execute os testes das áreas alteradas e dos fluxos relacionados. Para mudanças compartilhadas ou de maior risco, amplie a cobertura. Ao corrigir um bug, inclua um teste que reproduza a causa sempre que viável. Nunca enfraqueça uma verificação para fazê-la passar. Quando o comportamento esperado mudar, justifique a mudança e preserve as garantias anteriores ainda aplicáveis.

| Área | O que conferir |
| --- | --- |
| Acesso | Login, renovação, troca de conta, permissões, alertas de sessão e isolamento de alunos. |
| Dieta | Porções divididas, vários alimentos, fruta e gordura independentes, cálculo energético e nutricional, escolhas após reabrir, conclusão de refeições e calendário. |
| Treino | Semana automática e manual, mudança de data, primeiro toque na carga, séries atuais e retroativas, repetições, edição offline e sincronização sem duplicação. |
| Relatórios | Semanal, mensal e extra, datas, seis fotos quando exigidas, fila, reabertura, confirmação interrompida, comprovantes, rascunhos e recuperação da nuvem. |
| Treinador | Saúde do app, calendário unificado, pagamentos, protocolos, adesão, comparação de relatórios e fotos, modelos e janelas de feedback. |
| Histórico | Restaurar dietas e treinos separadamente, preservar versão anterior, séries e refeições, recusar conflitos e troca de aluno durante a operação. |
| App instalado | Inicialização, retomada, atualização de tela, modo econômico, funcionamento offline e atualização de versão sem perda dos dados locais. |

Use os comandos vigentes em `.github/workflows/` como referência. Execute as verificações abaixo na raiz do projeto conforme o escopo da mudança.

- `node scripts/security-check.mjs` e `node scripts/workflow-reliability-check.mjs` para permissões e fluxos compartilhados.
- `node scripts/student-food-choices-check.mjs` e `node scripts/session-durability-regression-check.mjs` para dieta e séries.
- `node scripts/report-submit-contract-check.mjs`, `node scripts/questionnaire-confirmation-check.mjs` e `node scripts/weekly-report-integrity-check.mjs` para entregas.
- `npm test --prefix tests/mobile` para a suíte móvel. Para investigar um caso no WebKit, use, por exemplo, `npm test --prefix tests/mobile -- --project=iphone-14-pro-max report-outbox.spec.mjs`. Consulte `.github/workflows/mobile-critical-flows.yml` para preparar as dependências.
- `node scripts/runtime-delivery-coherence-check.mjs` e `node scripts/installed-update-browser-check.mjs` para a entrega da versão e a migração de instalações antigas.

## Publicação e comunicação

- Revise o conjunto de alterações e os testes pertinentes antes de publicar. Quando houver mudança no app instalado, mantenha coerentes o número da revisão, o manifesto de versão, o HTML, os módulos, o atualizador e os caches dos service workers. Preserve as rotas antigas de atualização e uma forma segura de reverter a versão.
- Separe alterações documentais das versões do app. Uma mudança apenas de documentação não exige alterar o número da revisão, os caches ou o Firebase.
- Ao publicar, confira as verificações do repositório e a distribuição da versão aprovada. Diferencie a integração no Git, a publicação do site, eventuais mudanças no Firebase e a atualização efetiva em um aparelho.
- Comunique-se em português claro. Economize tempo e tokens, reutilize evidências válidas e sinalize riscos importantes. Ao concluir, informe o que mudou, os problemas encontrados, os testes executados, o que foi publicado e os limites da validação. Diferencie simulação de aparelho físico. Só declare resultados comprovados e não prometa ausência absoluta de bugs.
