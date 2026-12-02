# 1. YZ Kod Bekçisi (Doğrulama Borcu)

**Durum:** Planlama. Kararlar verildi, yapım planı onay bekliyor ([PLAN.md](PLAN.md)).

## Problem
YZ kodlama ajanları her gün daha fazla kod ve PR üretiyor, ama bu kodun kontrolü geride kalıyor. Kontrol edilmeden birleştirilen YZ kodu hata, güvenlik açığı ve teknik borç biriktiriyor. Rapor buna "doğrulama borcu" diyor.

## Rapordaki dayanak
- Geliştiricilerin %96'sı YZ'nin yazdığı koda tam güvenmiyor, ama yalnızca %48'i commit öncesi her zaman kontrol ediyor (Bölüm 1 ve 6).
- Kodlama ajanı taslağıyla açılan PR'ların payı hızla artıyor (Bölüm 1).
- Kod kalitesi göstergeleri YZ döneminde kötüleşiyor: kopyala-yapıştır artıyor, yeniden düzenleme azalıyor (Bölüm 6, GitClear).
- Darboğaz artık kod incelemesine kaymış durumda (Bölüm 5).

## Fikir
GitHub'a bağlanan bir araç: YZ tarafından yazılmış PR'ları tespit eder, otomatik kontrollerden geçirir ve her PR'a bir **risk puanı** verir. İnsan inceleyici böylece önce en riskli PR'lara bakar.

## Temel özellikler (taslak)
- PR'ın YZ ajanıyla mı yazıldığını tespit etme (commit imzası, bot hesabı, açıklama kalıpları)
- Testleri, güvenlik taramasını ve bağımlılık kontrolünü çalıştırma
- Kod kalitesi sinyalleri: tekrar eden kod, test kapsamı değişimi, değişen dosyanın kritikliği
- PR'a otomatik yorum: risk puanı ve gerekçeleri
- ~~Ekip paneli~~ → kapsam dışı (GitHub App gerektirir; 1. karara göre şimdilik yok)

## Verilen kararlar (2 Aralık 2026)
| # | Soru | Karar |
|---|---|---|
| 1 | Nasıl çalışsın? | **GitHub Action.** Her PR'da GitHub'ın kendi sunucusunda çalışır, ayrı sunucu gerekmez. |
| 2 | Risk puanı | **Kurallar + isteğe bağlı LLM yorumu.** Puan kurallardan gelir; API anahtarı verilirse LLM ayrıca açıklama yazar. |
| 3 | Hedef kullanıcı | **Tek geliştirici.** |
| 4 | Dil | **TypeScript.** |
| 5 | Amaç | **Gerçekten kullanılacak, yayınlanacak bir ürün** (GitHub Marketplace). |
