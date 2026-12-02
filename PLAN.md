# YZ Kod Bekçisi: Yapım Planı

**Durum:** M1 ve M2 tamamlandı (2 Aralık 2026). M2, test deposundaki PR #1'de doğrulandı: 90/100 yüksek risk, kırmızı `risk: yüksek` etiketi, tek ve güncellenen yorum. Sıradaki: M3, onay bekleniyor.

## Ürün tek cümlede
Bir depoya eklenen ve her PR'da çalışan bir **GitHub Action**. PR'ın YZ tarafından yazılıp yazılmadığını tespit eder, kurallara göre 0–100 arası bir **risk puanı** hesaplar ve PR'a gerekçeli bir yorum bırakır. API anahtarı verilirse bir LLM de bu yoruma açıklama ekler.

## Kullanıcı ne görür?
Depoya şu dosya eklenir: `.github/workflows/kod-bekcisi.yml`

```yaml
on: pull_request
permissions:
  contents: read
  pull-requests: write
jobs:
  bekci:
    runs-on: ubuntu-latest
    steps:
      - uses: <kullanici>/kod-bekcisi@v1
        with:
          llm-api-key: ${{ secrets.ANTHROPIC_API_KEY }}   # isteğe bağlı
```

Her PR'da şunlar olur:
- **PR yorumu:** Tek bir yorum; PR her güncellendiğinde aynı yorum yenilenir, yeni yorum açılmaz. İçinde risk puanı ve seviyesi (düşük / orta / yüksek), "YZ ile yazılmış mı?" tespiti ve kanıtları, puanı yükselten sinyallerin listesi ve (varsa) LLM'in açıklaması bulunur.
- **Etiket:** PR'a `risk: yüksek` gibi bir etiket eklenir.
- **Özet:** Action çalışma sayfasında ayrıntılı bir özet gösterilir.
- **İsteğe bağlı engelleme:** Puan belirlenen eşiği geçerse kontrol kırmızıya döner. Varsayılan olarak yalnızca uyarır, engellemez.

## Nasıl çalışır?

```
PR olayı
  │
  ├─ 1. PR verisini topla ── değişen dosyalar + diff, commit'ler, yazar, dal adı, açıklama
  │
  ├─ 2. YZ tespiti ──────── bot hesabı (copilot, claude, codex, devin…),
  │                          "Co-authored-by: Claude" gibi commit izleri,
  │                          dal adı kalıpları (claude/…, copilot/…), PR açıklaması işaretleri
  │                          → sonuç: evet / muhtemel / hayır + kanıtlar
  │
  ├─ 3. Risk sinyalleri (kurallar)
  │     • Boyut: değişen satır ve dosya sayısı
  │     • Test: kod değişti ama test eklenmedi / testler silindi
  │     • Hassas dosyalar: kimlik doğrulama, ödeme, veritabanı göçleri, CI iş akışları,
  │       Dockerfile, bağımlılık dosyaları
  │     • Yeni bağımlılık: eklenen paket gerçekten var mı, çok mu yeni?
  │       (YZ'nin uydurduğu paket riski; npm ve PyPI'de kontrol edilir)
  │     • Gizli bilgi: diff'te API anahtarı ya da parola kalıbı
  │     • Tekrar eden kod: diff içinde kopyala-yapıştır blokları
  │     • YZ ile yazılmışsa ağırlık çarpanı
  │
  ├─ 4. Puanlama ────────── ağırlıklı toplam → 0–100, seviye eşikleri.
  │                          Ağırlıklar ve hassas yollar depodaki
  │                          .github/kod-bekcisi.yml ile değiştirilebilir.
  │
  ├─ 5. LLM yorumu (isteğe bağlı) ── yalnızca anahtar verilirse:
  │                          diff özeti ve sinyaller gönderilir,
  │                          "neye dikkat etmeli" açıklaması alınır
  │
  └─ 6. Çıktılar ─────────── PR yorumu, etiket, özet, Action çıktıları (score, level)
```

## Teknik seçimler
- **TypeScript ve Node 24 çalışma ortamı.** GitHub'ın resmi `@actions/core` ve `@actions/github` paketleri kullanılır.
- **Tek dosya paketi:** Tüm kod tek bir `dist/index.js` dosyasında toplanır (Action'lar böyle dağıtılır).
- **Testler:** Vitest. Her sinyal örnek diff'lerle test edilir; GitHub API sahte nesnelerle taklit edilir.
- **LLM:** Anthropic API. Model, yapım aşamasında güncel seçeneklere bakılarak belirlenecek; sağlayıcı ileride değiştirilebilsin diye ince bir arayüz arkasında tutulacak.
- **Gizlilik:** Diff yalnızca kullanıcı API anahtarı verdiyse dışarı gönderilir. Bu durum README'de açıkça yazılacak.

## Aşamalar
| Aşama | İçerik | Bittiğinde |
|---|---|---|
| **M1. İskelet** | Proje kurulumu, PR verisini okuma, PR'a tek ve güncellenen yorum yazma | Test deposunda bir PR'a "merhaba" yorumu düşer |
| **M2. Risk sinyalleri** | Boyut, test, hassas dosya, gizli bilgi ve tekrar eden kod sinyalleri; puanlama; yapılandırma dosyası | Örnek PR'lar beklenen puanları alır, birim testleri geçer |
| **M3. YZ tespiti** | Bot, commit izi, dal adı ve açıklama sinyalleri | Claude, Copilot ve Codex PR örnekleri doğru tanınır |
| **M4. Bağımlılık kontrolü** | Yeni eklenen npm/PyPI paketlerinin varlık ve yaş kontrolü | Uydurma bir paket adı "yüksek risk" verir |
| **M5. LLM yorumu** | İsteğe bağlı açıklama, hata durumunda sessizce atlanması | Anahtar varken açıklama gelir, yokken her şey yine çalışır |
| **M6. Yayına hazırlık** | README, örnekler, sürümleme (v1), kendi CI'ı, Marketplace yayını | Başka bir depoda `uses: …@v1` ile çalışır |

## Netleşen kararlar (2 Aralık 2026)
| # | Soru | Karar |
|---|---|---|
| 1 | Ürün adı | **Kod Bekçisi** |
| 2 | PR yorumlarının dili | **İngilizce varsayılan**, `language: tr` ayarıyla Türkçe |
| 3 | Kodun yeri | `projeler/01-yz-kod-bekcisi/` **ayrı bir git deposu** olarak başlatılacak, sonra GitHub'a yüklenecek |
| 4 | Yüksek riskte davranış | **Yalnızca uyarı**; `fail-on: high` ayarıyla kontrol kırmızıya döner |
| 5 | Test deposu | Kullanıcı GitHub hesabında bir **test deposu** açacak; M1'den itibaren gerçek PR'larda denenecek |
