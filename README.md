# Encurtador de URLs em Nuvem com Analytics em Tempo Real

Projeto final da disciplina de **Arquiteturas de Computação em Nuvem**, consistindo em uma aplicação distribuída de três camadas baseada em microsserviços conteinerizados e implantada na **AWS** com foco em alta disponibilidade, escalabilidade horizontal, segurança de rede e observabilidade ponta a ponta.

**Autor:** Alexandre Pujol Lopes

---

## Cenário e Problema Resolvido

Campanhas digitais, eventos corporativos e ações de marketing frequentemente distribuem links extensos em múltiplos canais e sofrem picos repentinos de acesso em curtos intervalos de tempo. Uma arquitetura monolítica em servidor único gera ponto único de falha (SPOF), lentidão nos redirecionamentos e perda de visibilidade sobre o engajamento em tempo real.

A solução proposta resolve esse cenário por meio de um **Encurtador de URLs com Analytics em Tempo Real**, desacoplando o serviço de encurtamento/redirecionamento do serviço de telemetria de cliques, executando ambos de forma *stateless* em containers Docker sob balanceamento de carga Multi-AZ e persistência centralizada em banco relacional gerenciado.

---

## 0. Matriz RACI

Por se tratar de um projeto desenvolvido individualmente, todas as responsabilidades de execução (**R**) e aprovação técnica (**A**) ficam concentradas no autor, mantendo o docente da disciplina como parte consultada (**C**) nos critérios arquiteturais e informada (**I**) sobre as entregas finais.

| Etapa / Entregável | Alexandre Pujol Lopes | Professor / Avaliador |
| :--- | :---: | :---: |
| Definição do cenário, requisitos e escopo | **R / A** | **C / I** |
| Desenho da arquitetura de nuvem (3 camadas / Multi-AZ) | **R / A** | **I** |
| Desenvolvimento dos microsserviços e frontend (Docker) | **R / A** | **I** |
| Provisionamento da infraestrutura AWS (VPC, RDS, ALB, ASG, EC2) | **R / A** | **I** |
| Configuração de observabilidade (Prometheus, Grafana e Logs) | **R / A** | **I** |
| Validação de persistência, saúde e coleta de evidências | **R / A** | **I** |
| Documentação técnica (`README.md`), slides e demonstração | **R / A** | **I** |

> **Legenda:** **R** = Responsible (Executa) · **A** = Accountable (Responde pela entrega) · **C** = Consulted (Consultado) · **I** = Informed (Informado)

---

## 1. Arquitetura da Solução

A solução segue o padrão de **três camadas** (Apresentação, Aplicação em Microsserviços e Dados) implantado na região **`us-east-1`** da AWS, distribuído em duas Zonas de Disponibilidade (`us-east-1a` e `us-east-1b`).

### Diagrama de Arquitetura

```mermaid
flowchart TB
    User([Usuário / Navegador]) -->|HTTP :80| ALB["Application Load Balancer<br/>shortener-alb (Multi-AZ)"]

    subgraph VPC["AWS VPC (us-east-1)"]
        ALB -->|Forward HTTP :80| TG["Target Group<br/>shortener-tg (Health Check HTTP)"]

        subgraph ASG["Auto Scaling Group: shortener-asg (Min: 2 | Desired: 2 | Max: 4)"]
            direction LR

            subgraph AZ1["Availability Zone: us-east-1a"]
                subgraph EC2_1["EC2 t3.small (Launch Template: shortener-lt)"]
                    NGINX1["Frontend / Proxy<br/>Nginx (:80)"]
                    URL1["url-service<br/>(:3001)"]
                    ANA1["analytics-service<br/>(:3002)"]
                    PROM1["Prometheus<br/>(:9090)"]
                    GRAF1["Grafana<br/>(:3000)"]

                    NGINX1 -->|"/api/urls & /r/:code"| URL1
                    NGINX1 -->|"/api/analytics"| ANA1
                    PROM1 -.->|"Scrape /metrics"| URL1
                    PROM1 -.->|"Scrape /metrics"| ANA1
                    GRAF1 -.->|"PromQL :9090"| PROM1
                end
            end

            subgraph AZ2["Availability Zone: us-east-1b"]
                subgraph EC2_2["EC2 t3.small (Launch Template: shortener-lt)"]
                    NGINX2["Frontend / Proxy<br/>Nginx (:80)"]
                    URL2["url-service<br/>(:3001)"]
                    ANA2["analytics-service<br/>(:3002)"]
                    PROM2["Prometheus<br/>(:9090)"]
                    GRAF2["Grafana<br/>(:3000)"]

                    NGINX2 -->|"/api/urls & /r/:code"| URL2
                    NGINX2 -->|"/api/analytics"| ANA2
                    PROM2 -.->|"Scrape /metrics"| URL2
                    PROM2 -.->|"Scrape /metrics"| ANA2
                    GRAF2 -.->|"PromQL :9090"| PROM2
                end
            end
        end

        TG --> NGINX1
        TG --> NGINX2

        SG["Security Group: shortener-db-sg<br/>TCP 5432 restrito à VPC (172.31.0.0/16)"]
        RDS[("Amazon RDS PostgreSQL<br/>shortener-db (db.t3.micro)<br/>Acesso Público: Não")]

        URL1 -->|SQL / TLS| SG
        ANA1 -->|SQL / TLS| SG
        URL2 -->|SQL / TLS| SG
        ANA2 -->|SQL / TLS| SG
        SG --> RDS
    end
```

### Detalhamento das Camadas e Componentes

| Camada | Componente / Serviço | Responsabilidade |
| :--- | :--- | :--- |
| **Borda e Roteamento** | **ALB (`shortener-alb`) + Target Group (`shortener-tg`)** | Ponto de entrada único (`HTTP:80`), distribuição de carga entre zonas e verificação contínua de integridade das instâncias. |
| **Apresentação (Camada 1)** | **Container `frontend` (Nginx + HTML/CSS/JS)** | Entrega a interface web do encurtador e atua como proxy reverso interno para os microsserviços de backend. |
| **Aplicação (Camada 2)** | **Container `url-service` (`:3001`)** | Recebe URLs originais, gera códigos curtos únicos, executa o redirecionamento (`/r/:code`) e expõe métricas em `/metrics`. |
| **Aplicação (Camada 2)** | **Container `analytics-service` (`:3002`)** | Contabiliza cliques em tempo real, consolida estatísticas para o painel web e expõe métricas customizadas em `/metrics`. |
| **Dados (Camada 3)** | **Amazon RDS PostgreSQL (`shortener-db`)** | Persistência centralizada e compartilhada entre todas as instâncias EC2, garantindo consistência mesmo sob balanceamento. |
| **Observabilidade** | **Prometheus (`:9090`) + Grafana (`:3000`)** | Coleta periódica de séries temporais (scraping) e visualização em tempo real via dashboard customizado. |

### Fluxos Principais da Aplicação

1. **Encurtamento de URL:** O navegador envia a URL original via `HTTP:80` para o `shortener-alb` → o ALB encaminha para uma instância EC2 saudável → o Nginx (`frontend`) direciona a requisição ao `url-service` → o código curto é gerado e persistido no RDS PostgreSQL (`shortener-db`).
2. **Redirecionamento e Registro de Clique:** Ao acessar `/r/<codigo>`, o ALB distribui a chamada para qualquer nó saudável → o backend consulta o destino no RDS, aciona o registro de clique no `analytics-service` (incrementando o banco e o contador `analytics_clicks_recorded_total`) e redireciona o usuário para a URL original.
3. **Consulta de Telemetria e Métricas:** A interface web consulta o `analytics-service` para atualizar a tabela de cliques em tempo real, enquanto o Prometheus coleta `/metrics` dos dois serviços a cada intervalo e alimenta os painéis do Grafana.

---

## Alta Disponibilidade (HA), Escalabilidade e Segurança

* **Balanceamento Multi-AZ:** O `shortener-alb` opera em duas sub-redes em zonas distintas (`us-east-1a` e `us-east-1b`), eliminando ponto único de falha na camada de aplicação.
* **Auto Scaling e Autocura:** O `shortener-asg` utiliza o Launch Template `shortener-lt` (`t3.small`, Amazon Linux 2023) com **capacidade mínima e desejada de 2 instâncias** e **máxima de 4 instâncias**. Com health checks combinados (**EC2 + ELB**), qualquer nó que fique indisponível é removido do balanceamento e substituído automaticamente.
* **Aplicação Stateless com Estado Centralizado:** Nenhuma informação de link ou clique fica presa ao disco local das EC2s; toda persistência ocorre no Amazon RDS, garantindo que requisições consecutivas atendidas por instâncias diferentes retornem exatamente os mesmos dados.
* **Isolamento de Banco de Dados:** A instância `shortener-db` está configurada com **`Publicly accessible: No`**. O Security Group `shortener-db-sg` restringe o tráfego de entrada na porta `5432` exclusivamente à faixa interna da VPC (`172.31.0.0/16`), impedindo acesso direto pela internet. As variáveis sensíveis (`DATABASE_URL`) são injetadas em tempo de execução via arquivo `.env` fora do controle de versão.

---

## Monitoramento e Observabilidade

A observabilidade da solução combina **métricas em tempo real**, **logs estruturados da aplicação** e **eventos gerenciados da infraestrutura AWS**:

1. **Coleta de Métricas (Prometheus):** Realiza scraping contínuo dos endpoints `http://url-service:3001/metrics` e `http://analytics-service:3002/metrics`, validando saúde e latência de coleta em milissegundos.
2. **Visualização (Grafana — Dashboard `Encurtador AWS`):** Conectado ao Prometheus (`http://prometheus:9090`), acompanha três painéis principais:
   * **Cliques Registrados em Tempo Real:** métrica customizada de negócio `analytics_clicks_recorded_total`.
   * **Disponibilidade dos Microsserviços (UP):** métrica `up` confirmando ambos os serviços ativos (`1`).
   * **Consumo de Memória (Bytes):** métrica `process_resident_memory_bytes` para acompanhar uso de recursos dos processos.
3. **Logs e Eventos:**
   * Microsserviços emitem logs estruturados em JSON (`service_started`, `click_recorded`, código curto e identificador do container).
   * Nginx registra acessos e verificações contínuas do `ELB-HealthChecker/2.0`.
   * A AWS registra o ciclo de vida da infraestrutura em **RDS → Logs & events** e **ASG → Activity**.

---

## 2. Organização do Código e Execução

### Stack Tecnológica

* **Infraestrutura:** AWS (EC2, Application Load Balancer, Target Group, Auto Scaling Group, Launch Template, RDS PostgreSQL, VPC e Security Groups)
* **Conteinerização:** Docker e Docker Compose (`docker-compose.aws.yml`)
* **Aplicação:** Nginx (proxy reverso e frontend estático), microsserviços `url-service` e `analytics-service`, PostgreSQL 15
* **Observabilidade:** Prometheus e Grafana

### Como Executar em Ambiente EC2 / Docker

1. Clone o repositório e acesse o diretório do projeto:
   ```bash
   git clone <URL_DO_REPOSITORIO>
   cd encurtador-url-cloud
   ```
2. Crie o arquivo `.env` na raiz do projeto com a string de conexão do RDS:
   ```env
   DATABASE_URL=postgres://<USUARIO>:<SENHA>@<ENDPOINT_RDS>:5432/shortener?sslmode=no-verify
   ```
3. Inicialize o schema do banco de dados (`db/init.sql`) e suba a stack completa:
   ```bash
   docker compose -f docker-compose.aws.yml up -d --build
   ```
4. Verifique o status dos containers:
   ```bash
   docker compose -f docker-compose.aws.yml ps
   ```

---

## 4 e 5. Evidências de Infraestrutura, Logs e Observabilidade

### Logs da Aplicação
* Registro completo de execução dos containers (`url-service`, `analytics-service` e `frontend`), comprovando inicialização dos serviços, health checks do ALB e eventos JSON `click_recorded`: [`docs/logs/logs-aplicacao.txt`](docs/logs/logs-aplicacao.txt)

### Dashboard Real e Coleta de Métricas

**Grafana — Dashboard `Encurtador AWS` (Cliques, Disponibilidade e Memória):**
![Grafana Dashboard](docs/evidencias/grafana-dashboard.png)

**Prometheus — Target Health (`url-service` e `analytics-service` UP):**
![Prometheus Targets](docs/evidencias/prometheus-targets.png)

### Infraestrutura AWS e Aplicação em Execução

**Aplicação em funcionamento via DNS do Application Load Balancer:**
![Aplicação Funcionando](docs/evidencias/aplicacao-funcionando.png)

**Application Load Balancer (`shortener-alb`) Multi-AZ e Listener `HTTP:80`:**
![ALB Overview](docs/evidencias/alb-overview.png)

**Target Group (`shortener-tg`) com 2 instâncias `Healthy` em `us-east-1a` e `us-east-1b`:**
![Target Group Healthy](docs/evidencias/target-group-healthy.png)

**Auto Scaling Group (`shortener-asg`) — Capacidade (2–4) e Histórico de Atividades:**
![ASG Details](docs/evidencias/asg-details.png)
![ASG Activity](docs/evidencias/asg-activity.png)

**Amazon RDS (`shortener-db`) — Eventos do Banco e Security Group Restrito (`shortener-db-sg`):**
![RDS Logs e Events](docs/evidencias/rds-logs-events.png)
![RDS Security Group](docs/evidencias/rds-security-group.png)

---

## 6. Apresentação e Demonstração

* **Slides da Apresentação:** [`docs/apresentacao.pdf`](docs/apresentacao.pdf)
* **Demonstração Gravada:** vídeo demonstrando a arquitetura provisionada na AWS (RDS, ALB, Target Group, ASG), encurtamento e redirecionamento de URLs ao vivo com persistência comprovada, além da atualização das métricas em tempo real no Prometheus e Grafana.