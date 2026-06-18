# Context Graph RAG-Wiki Sunum Raporu

## 1. Projenin Kısa Tanımı

Context Graph, yapay zeka sohbet geçmişlerini yerel olarak içe aktaran, bu verileri aranabilir hale getiren, Gemini destekli semantik indeks oluşturan, kaynak göstererek soru cevaplayan ve konuşmalar arasındaki ilişkileri graph görünümünde görselleştiren local-first bir masaüstü uygulamasıdır.

Bu ödev kapsamında proje, klasik bir "RAG chatbot" olarak değil, `rag-wiki` fikrine doğru evrilen dar alanlı ve kaynak disiplinli bir soru cevaplama prototipi olarak sunulmaktadır.

Temel iddia şudur:

> Sistem her soruya cevap vermeye çalışmamalıdır. Sadece yerel arşivde yeterli kanıt varsa cevap vermeli; kanıt yoksa açıkça geri çekilmelidir.

Bu yaklaşım hocanın verdiği rag-wiki fikrindeki ana probleme karşılık gelir: klasik RAG sistemleri çoğu zaman en yakın chunk'ları bulup cevap üretir, fakat cevabın gerçekten kapsam içinde, güvenli ve kaynaklarla destekli olup olmadığını yeterince denetlemez.

## 2. Ödevle İlişki

Ödev metninde istenen ana çıktılar şunlardır:

- `idea.md` içeriği;
- `AGENT.md` içeriği;
- private repository;
- hocaya collaboration verilmesi;
- coding agent ile uygulamanın ayağa kaldırılması;
- uygulamaya ait ekran kaydının YouTube liste dışı paylaşılması;
- README içinde video linkinin verilmesi;
- ödev cevabı olarak repo linkinin verilmesi.

Bu repo bu beklentilere göre düzenlenmiştir:

| Beklenen çıktı | Repodaki karşılığı |
| --- | --- |
| Fikir dokümanı | `idea.md` |
| Agent yönergesi | `AGENT.md` |
| Çalışan uygulama | Tauri + React masaüstü uygulaması |
| Mimari açıklama | `docs/PRESENTATION.md` ve bu dosya |
| RAG-wiki şeması | `substrate/micro-wikis/context-graph/schema.yaml` |
| Eval başlangıcı | `eval/rag-eval.jsonl` |
| Demo akışı | `docs/DEMO_SCRIPT.md` |
| Ekran görüntüleri | `docs/screenshots/` |

## 3. Ruby on Rails Meselesi

Ders Ruby on Rails dersi olduğu için bu nokta önemlidir. Ancak paylaşılan ödev metninde "uygulama Ruby on Rails ile yazılmalıdır" gibi açık bir şart bulunmamaktadır. Ödev daha çok coding agent kullanımını, `idea.md` ve `AGENT.md` çıktısını, çalışan uygulamayı ve demo kaydını istemektedir.

Hocanın verdiği rag-wiki gist'i de framework bağımlı bir uygulama tarifi değildir. Orada anlatılan şey bir mimari örüntüdür:

- dar alanlı micro-wiki;
- operational schema;
- guideline-in-the-loop verification;
- refusal/escalation;
- writeback;
- ratchet/eval disiplini.

Bu projede kullanılan teknoloji yığını Rails değildir:

- Tauri 2;
- React 18;
- TypeScript;
- Rust;
- SQLite;
- Gemini API.

Fakat mimari Rails'e taşınabilir durumdadır:

| Mevcut yapı | Rails karşılığı |
| --- | --- |
| Tauri/Rust komutları | Rails controller/service katmanı |
| SQLite repository | ActiveRecord modelleri |
| TypeScript servisleri | Ruby service object'leri |
| RAG indexing butonu | ActiveJob / Sidekiq job |
| Gemini provider wrapper | Ruby Gemini client service |
| Local SQLite | PostgreSQL + pgvector |
| React graph ekranı | Rails içinde React/Sigma bileşeni veya Hotwire sayfası |
| `eval/rag-eval.jsonl` | Rake task / RSpec eval runner |

Bu nedenle proje, Rails dersi bağlamında "Rails ile yazılmış final ürün" olarak değil, "coding agent ile geliştirilmiş çalışan rag-wiki prototipi ve Rails'e taşınabilir mimari tasarım" olarak sunulmalıdır.

## 4. Problem

Klasik RAG sistemlerinin genel akışı şöyledir:

1. dokümanları chunk'lara böl;
2. chunk'ları embed et;
3. soru gelince en yakın chunk'ları getir;
4. chunk'ları LLM'e bağlam olarak ver;
5. cevap üret.

Bu yaklaşım birçok durumda işe yarar, fakat yüksek hassasiyet isteyen alanlarda sorunludur. Çünkü sistem genellikle şu soruları açıkça sormaz:

- Gelen soru gerçekten sistemin kapsamı içinde mi?
- Getirilen kaynaklar cevap için yeterli mi?
- Cevap kaynaklarla uyumlu mu?
- Cevap halüsinasyon içeriyor mu?
- Sistem cevap vermek yerine susmalı mı?

Context Graph bu problemi şu şekilde ele alır:

- veriyi yerelde tutar;
- kaynak konuşmaları görünür yapar;
- cevapları source card'lar ile gösterir;
- semantik ilişkileri graph ile denetlenebilir hale getirir;
- RAG cevabının evidence/citation durumunu hesaplar;
- gelecekte guideline gate ve writeback mekanizmaları için dosya yapısını hazırlar.

## 5. Ürün Perspektifi

Kullanıcı açısından uygulama şunu yapar:

1. Claude JSON export dosyası veya demo arşiv içe aktarılır.
2. Uygulama JSON yapısını önizler.
3. Kullanıcı import'u onaylar.
4. Konuşmalar, mesajlar ve chunk'lar SQLite'a kaydedilir.
5. Kullanıcı konuşmaları gezebilir, favorileyebilir, arayabilir.
6. RAG index oluşturulur.
7. Ask ekranında arşive kaynaklı soru sorulur.
8. Cevap, kaynak kartları ve evidence/citation metrikleriyle gösterilir.
9. Graph ekranında konuşmalar arasındaki semantik yakınlık kümeleri görülür.

Bu akış, "kişisel AI sohbet arşivi için güvenli ve kaynaklı bilgi sistemi" fikrini göstermektedir.

## 6. Yüksek Seviye Mimari

```mermaid
flowchart TD
  User["Kullanıcı"] --> UI["React UI"]
  UI --> AppService["AppService"]
  AppService --> ImportService["ImportService"]
  AppService --> RagService["RagService"]
  AppService --> GraphService["GraphService"]
  ImportService --> Parser["Claude Parser"]
  ImportService --> Chunker["ChunkService"]
  RagService --> Provider["RagAiProvider"]
  GraphService --> Provider
  Provider --> Gemini["Gemini API"]
  AppService --> Repository["ContextGraphRepository"]
  Repository --> SQLite["SQLite"]
  UI --> Tauri["Tauri/Rust Commands"]
  Tauri --> FileSystem["Yerel dosya sistemi"]
  Tauri --> Settings["Yerel settings.json"]
```

Mimarinin ana fikri katmanları ayırmaktır:

- UI sadece ekran ve kullanıcı etkileşimiyle ilgilenir.
- Servis katmanı iş akışlarını yönetir.
- Repository katmanı veritabanı detaylarını saklar.
- Tauri/Rust katmanı masaüstü yetenekleri sağlar.
- Gemini provider katmanı dış AI çağrılarını izole eder.

## 7. Kullanılan Teknolojiler

| Katman | Teknoloji | Sebep |
| --- | --- | --- |
| Masaüstü kabuk | Tauri 2 | Yerel dosya erişimi ve hafif desktop paketleme |
| UI | React 18 | Bileşen tabanlı ekran geliştirme |
| Dil | TypeScript | Tip güvenliği ve servis mimarisi |
| Native katman | Rust | Tauri command'leri, Gemini HTTP çağrıları, settings yönetimi |
| Veritabanı | SQLite | Local-first, tek kullanıcı, dosya tabanlı kalıcılık |
| Stil | Tailwind CSS | Hızlı ve tutarlı UI geliştirme |
| Graph | graphology, Louvain, Sigma | Semantik konuşma graph'ı ve community detection |
| AI | Gemini API | Embedding ve kaynaklı cevap üretimi |
| Test | Vitest, Testing Library | Servis ve ekran testleri |

## 8. Veri Modeli

Uygulama ham veri, normalize veri ve türetilmiş veriyi ayırır.

| Veri | Amaç |
| --- | --- |
| `source_imports` | Import edilen dosyanın metadata ve ham içeriği |
| `conversations` | Normalize edilmiş konuşma kayıtları |
| `messages` | Mesajlar, roller, sıralama ve hash bilgileri |
| `chunks` | RAG retrieval için oluşturulan sabit parçalar |
| `chunk_embeddings` | Gemini embedding vektörleri |
| `graph_label_cache` | Graph community label cache'i |
| `settings.json` | Tema, model, reranker ve Gemini API key |

Bu ayrım önemlidir çünkü embedding ve graph label gibi veriler kaynak gerçek değil, yeniden üretilebilir türetilmiş verilerdir.

## 9. Import Pipeline

```mermaid
flowchart LR
  A["JSON seç"] --> B["Dosyayı yerelde oku"]
  B --> C["SHA-256 hash"]
  C --> D["JSON parse"]
  D --> E["Kaynak tespiti"]
  E --> F["Claude parser"]
  F --> G["Normalize"]
  G --> H["Preview"]
  H --> I["Confirm import"]
  I --> J["Duplicate kontrol"]
  J --> K["SQLite transaction"]
  K --> L["Conversations/messages/chunks"]
```

Import akışı bilinçli olarak iki aşamalıdır:

1. Önce dosya okunur ve kullanıcıya preview gösterilir.
2. Kullanıcı onay verirse veritabanına yazılır.

Bu sayede uygulama, kullanıcı onayı olmadan arşiv verisini kalıcı hale getirmez.

## 10. RAG Pipeline

```mermaid
flowchart LR
  Q["Soru"] --> Ready["Provider ve index kontrolü"]
  Ready --> Embed["Query embedding"]
  Embed --> Vector["Vector adayları"]
  Q --> Keyword["Keyword adayları"]
  Vector --> Hybrid["Hybrid ranking"]
  Keyword --> Hybrid
  Hybrid --> Sources["Kaynak kartları"]
  Sources --> Prompt["Grounded prompt"]
  Prompt --> LLM["Gemini answer"]
  LLM --> Citation["Citation/evidence check"]
  Citation --> UI["Cevap + kaynaklar + diagnostics"]
```

RAG tarafındaki önemli kararlar:

- index manuel oluşturulur;
- embedding'ler kalıcı olarak SQLite'ta saklanır;
- query tarafında semantic ve lexical sinyaller birleştirilir;
- cevap sadece dönen kaynaklar üzerinden üretilmeye zorlanır;
- cevap sonrası citation kalitesi denetlenir;
- kaynak yoksa sistem insufficient context dönebilir.

Bu, rag-wiki fikrindeki "emin değilse cevap verme" disiplinine geçiş için temel oluşturur.

## 11. Graph Pipeline

```mermaid
flowchart TD
  ChunkEmbeddings["Chunk embeddings"] --> ConversationVector["Conversation vector"]
  ConversationVector --> Similarity["Cosine similarity"]
  Similarity --> Edges["Graph edges"]
  Edges --> Louvain["Louvain communities"]
  Louvain --> Layout["Graph layout"]
  Layout --> Screen["Graph screen"]
  Louvain --> Labels["Optional Gemini cluster labels"]
```

Graph ekranı sadece görsel bir süs değildir. Şunları sağlar:

- arşivdeki konu kümelerini görme;
- konuşmalar arası yakınlıkları inceleme;
- RAG index'in ürettiği semantik yapıyı denetleme;
- kaynak arşivin hangi bölgelerde yoğunlaştığını anlama.

## 12. RAG-Wiki ile Eşleşme

| RAG-wiki kavramı | Bu projedeki karşılık |
| --- | --- |
| Micro-wiki | `substrate/micro-wikis/context-graph/` |
| Operational schema | `schema.yaml` |
| Runtime | `RagService` ve Ask ekranı |
| Retrieval | `chunk_embeddings`, keyword/semantic ranking |
| Verification/gate | Citation/evidence diagnostics, gelecekte explicit gate |
| Eval ratchet | `eval/rag-eval.jsonl` |
| Writeback | Planlandı, schema içinde hedef path tanımlı |

Mevcut uygulama henüz tam "wiki üstünden çalışan" bir sistem değildir. Hâlâ chunk tabanlı retrieval kullanır. Fakat repo, bu chunk tabanlı sistemden micro-wiki tabanlı sisteme geçiş yolunu açıkça göstermektedir.

## 13. Ekran Görüntüleri

Ekran görüntüleri şu klasörde tutulur:

```text
docs/screenshots/
```

Hazırlanan görseller:

1. `01-import.png` - Import / demo archive preview.
2. `02-imports.png` - Import history.
3. `03-conversations.png` - Conversation browser.
4. `04-ask.png` - Ask ekranı, kaynak kartları ve cevap.
5. `05-graph.png` - Semantic conversation graph.
6. `06-settings.png` - Gemini/RAG settings.

![Import / demo archive preview](screenshots/01-import.png)
![Import history](screenshots/02-imports.png)
![Conversation browser](screenshots/03-conversations.png)
![Ask ekranı ve kaynak kanıtları](screenshots/04-ask.png)
![Semantic conversation graph](screenshots/05-graph.png)
![Gemini/RAG settings](screenshots/06-settings.png)

Bu görseller README ve bu rapor içinde projenin çalıştığını görsel olarak kanıtlar.

## 14. Ölçekleme Stratejisi

### 14.1 Mevcut Local-First Ölçek

Şu anki mimari tek kullanıcı ve kişisel arşiv için uygundur:

- SQLite yeterince basit ve hızlıdır.
- Embedding'ler yerelde cache'lenir.
- Import manuel olduğu için API maliyeti kontrol edilir.
- Tauri sayesinde server zorunluluğu yoktur.

### 14.2 Daha Büyük Yerel Arşivler

Büyük arşivler için yapılacaklar:

- streaming JSON parser;
- import progress ve cancellation;
- SQLite FTS5'in aktif kullanımı;
- embedding job'larının resumable hale getirilmesi;
- raw import içeriğinin SQLite yerine dosya blob olarak saklanması;
- local vector index veya `sqlite-vec`;
- graph için scope/cap/pagination stratejileri.

### 14.3 Multi-User Ürünleşme

Çok kullanıcılı versiyon için:

- PostgreSQL;
- pgvector veya ayrı vector database;
- background workers;
- object storage;
- tenant isolation;
- authentication/authorization;
- API server;
- observability;
- retrieval quality metrics;
- refusal/escalation analytics.

### 14.4 Rails'e Taşıma

Rails versiyonu için önerilen mimari:

- `Conversation`, `Message`, `Chunk`, `Embedding` ActiveRecord modelleri;
- `ImportService`, `RagService`, `GraphService` Ruby service object'leri;
- ActiveJob/Sidekiq ile embedding ve eval job'ları;
- PostgreSQL + pgvector;
- Hotwire veya React frontend;
- Rake task ile `eval/rag-eval.jsonl` çalıştırma.

Bu sayede mevcut prototip, Rails ders bağlamına uygun bir server-side mimariye çevrilebilir.

## 15. Güvenlik ve Gizlilik

Güçlü taraflar:

- veri yerelde saklanır;
- login/cloud sync yoktur;
- Gemini çağrıları kullanıcı API key girip aksiyon aldığında yapılır;
- API key repo'ya yazılmaz;
- private export ve SQLite dosyaları `.gitignore` ile dışlanır.

Riskler:

- Gemini çağrılarında seçilen metinler dış servise gider;
- SQLite DB özel arşiv verisi içerir;
- raw import içeriği disk boyutunu artırabilir;
- çok büyük dosyalar için stres testi gerekir;
- production migration sistemi henüz olgun değildir.

## 16. Tamamlananlar

- Çalışan Tauri desktop app.
- Claude-compatible import.
- Local SQLite persistence.
- Conversation browser.
- Keyword search.
- RAG indexing.
- Grounded Ask.
- Source cards.
- Citation/evidence diagnostics.
- Semantic graph.
- Gemini settings.
- Assignment dosyaları: `idea.md`, `AGENT.md`, schema, eval.

## 17. Eksikler ve Gelecek İşler

- Raw kaynaklardan derlenmiş wiki page üretimi.
- Ayrı bir guideline verification step.
- Human escalation queue.
- Writeback UI.
- Daha büyük eval seti.
- Rails server implementation.
- Multi-user deploy mimarisi.

## 18. Sonuç

Context Graph, ödev için güçlü bir başlangıç noktasıdır çünkü sadece fikir dokümanı değil, gerçekten çalışan bir local-first RAG uygulaması sunar.

Proje şu anda rag-wiki fikrinin tamamını bitirmiş değildir. Fakat RAG-wiki'ye geçiş için gerekli ana parçaları gösterir:

- dar alan;
- yerel kaynak;
- retrieval;
- kaynaklı cevap;
- evidence diagnostics;
- graph ile denetlenebilirlik;
- operational schema;
- eval ratchet başlangıcı.

Bu nedenle teslim argümanı şu olmalıdır:

> Bu proje, generic chatbot yerine kaynaklı, dar alanlı, ölçülebilir ve gerektiğinde geri çekilebilen bir RAG-wiki asistanına doğru evrilen çalışan bir prototiptir.
