# Kumquat kullanım kılavuzu

Kumquat; bir senaryoyu, konuyu, belgeyi, makaleyi veya kendi kaydınızı bitmiş bir kısa videoya dönüştürür. Tamamen kendi bilgisayarınızda çalışır: dosyalarınız diskte kalır ve siz tahmini maliyeti görüp bir harcama üst sınırı belirlemeden hiçbir ücretli sağlayıcıya istek gönderilmez.

English: [User guide (English)](USAGE.md)

> Proje durumu: erken alfa (v0.1). Pürüzler ve kırıcı değişiklikler bekleyin. Neyin doğrulandığını görmek için [status.md](status.md) dosyasına bakın.

## İçindekiler

1. [Gereksinimler](#1-gereksinimler)
2. [Kurulum ve başlatma](#2-kurulum-ve-başlatma)
3. [İlk açılış: kurulum sihirbazı](#3-ilk-açılış-kurulum-sihirbazı)
4. [API anahtarları ve DEMO modu](#4-api-anahtarları-ve-demo-modu)
5. [İlk videonuzu yapın](#5-ilk-videonuzu-yapın)
6. [Düzenleyici, üretim ve dışa aktarma](#6-düzenleyici-üretim-ve-dışa-aktarma)
7. [Ayarlar](#7-ayarlar)
8. [Şablonlar, stiller, Trend Radar ve toplu üretim](#8-şablonlar-stiller-trend-radar-ve-toplu-üretim)
9. [Dosyalarınız ve gizlilik](#9-dosyalarınız-ve-gizlilik)
10. [Sorun giderme](#10-sorun-giderme)
11. [Yardım](#11-yardım)

## 1. Gereksinimler

- **Node.js 22.5 veya üzeri** (Node 25 ile geliştirildi).
- `PATH` üzerinde **FFmpeg ve ffprobe**.
- İsteğe bağlı: YouTube, Instagram Reels ve TikTok URL içe aktarımı için **yt-dlp**.
- Güncel bir tarayıcı (Chrome, Edge, Firefox veya Safari). İlk render sırasında Remotion için başsız Chrome indirilir (yaklaşık 100 MB, tek seferlik).
- **Platform desteği**

| Platform | Durum | Notlar |
| --- | --- | --- |
| macOS (Apple silicon) | Birincil, test edilmiş | Masaüstü başlatıcı (`Kumquat.app`) ve sistem sesli DEMO anlatımı burada çalışır |
| Linux | Geliştirici tarafından test edilmemiş | CI; typecheck, lint, test ve build'i Ubuntu'da çalıştırıyor; DEMO anlatımı sentetik tona düşer |
| Windows | Geliştirici tarafından test edilmemiş; topluluk kurulum testi başarılı | Aşağıdaki Windows notlarına bakın; başlatıcı ve sistem sesli DEMO anlatımı sadece macOS'te |

Tarayıcının gördüğü her şey iki yerel süreç tarafından sunulur: **web arayüzü** (Next.js) ve **worker** (uzun işleri çalıştırır). İkisi de yalnızca `127.0.0.1` adresini dinler.

## 2. Kurulum ve başlatma

### macOS

```bash
brew install ffmpeg            # isteğe bağlı: brew install yt-dlp
git clone https://github.com/ardakaano/kumquat.git
cd kumquat
npm install                    # sadece ilk sefer
cp .env.example .env           # isteğe bağlı: API anahtarlarını buraya veya uygulamaya ekleyin
npm run dev                    # web arayüzü + worker, http://127.0.0.1:3000
```

<http://127.0.0.1:3000> adresini açın. İsteğe bağlı: `npm run install:launcher` masaüstünüzde `Kumquat.app` oluşturur; sunucuyu başlatır ve tarayıcıyı açar. Her şeyi durdurmak için `npm run stop` (macOS/Linux).

Başlatıcıyı kullanacaksanız proje klasörünü Masaüstü, Belgeler ve İndirilenler dışında tutun: macOS gizlilik koruması, Finder'dan açılan uygulamanın orada sunucuyu başlatmasını engelleyebilir.

### Linux

```bash
sudo apt install ffmpeg        # Debian/Ubuntu; isteğe bağlı: pipx install yt-dlp
# Node.js 22.5+ kurun (NodeSource veya nvm gibi bir sürüm yöneticisi), sonra:
git clone https://github.com/ardakaano/kumquat.git
cd kumquat
npm install
cp .env.example .env
npm run dev
```

### Windows

PowerShell veya Windows Terminal kullanın. Önce Git, Node.js 22.5+ ve FFmpeg kurun:

```powershell
winget install OpenJS.NodeJS.LTS
winget install Gyan.FFmpeg
winget install Git.Git
winget install yt-dlp.yt-dlp   # isteğe bağlı: YouTube/Reels/TikTok içe aktarımı

git clone https://github.com/ardakaano/kumquat.git
cd kumquat
npm install
copy .env.example .env
npm run dev
```

<http://127.0.0.1:3000> adresini açın. FFmpeg'i kurduktan sonra terminali kapatıp yeniden açın; `ffmpeg -version` ve `ffprobe -version` çalışmalı.

Windows notları:

- Masaüstü başlatıcı (`npm run install:launcher`) sadece macOS içindir.
- Windows'ta DEMO anlatımı için sistem sesi yoktur; sentetik tona düşer. Gerçek konuşma için `ELEVENLABS_API_KEY` ekleyin.
- `npm run stop`, Windows'ta `lsof` bulunmadığı için port aramasını atlar; sunucuyu terminalinde `Ctrl+C` ile kapatın.
- `npm run dev` iki süreci başlatmazsa iki ayrı terminalde `npm run dev:web` ve `npm run worker` çalıştırın.
- URL içe aktarımı için `yt-dlp`'nin `PATH` üzerinde olması gerekir; bulunamazsa `.env` içinde `YTDLP_PATH` değişkenini `yt-dlp.exe` dosyasının tam yolu olarak ayarlayın.

### Komutlar

| Komut | Ne yapar |
| --- | --- |
| `npm run dev` | Web arayüzü + worker birlikte |
| `npm run dev:web` / `npm run worker` | İki süreci ayrı ayrı çalıştırır |
| `npm run stop` | Web arayüzünü ve worker'ı durdurur (macOS/Linux'ta `lsof` kullanır) |
| `npm run build && npm start` | Üretim derlemesi ve çalıştırma |
| `npm run demo` | Komut satırından DEMO video üretir (`npm run demo -- tr samples`) |
| `npm run install:launcher` | macOS masaüstü uygulama simgesini oluşturur |

## 3. İlk açılış: kurulum sihirbazı

<http://127.0.0.1:3000> adresini ilk açtığınızda Kumquat proje listesi yerine kısa bir kurulum sihirbazı başlatır:

1. **Karşılama** — Kumquat'ın ne yaptığı ve nelerin bilgisayarınızda kaldığı. **Get started** düğmesine basın.
2. **Sistem kontrolü** — FFmpeg/ffprobe, worker ve Node.js sürümünü kontrol eder, veri klasörünüzü gösterir. Eksik bir şey varsa kart nasıl düzelteceğinizi söyler; kurduktan sonra **Re-check** düğmesine basın. FFmpeg olmadan devam edebilirsiniz ama render için gerekir.
3. **Nasıl çalışmak istersiniz?** — **DEMO mode** (ücretsiz, anahtarsız) veya **Connect providers** seçin ve varsa API anahtarlarınızı yapıştırın (her anahtar Save'a bastığınız anda kaydedilir; **Test (free)** ücret harcamadan doğrular). Anahtarları tamamen atlayabilirsiniz.
4. **Yeni videolar için varsayılanlar** — varsayılan dil (English/Türkçe), format (9:16 veya 16:9), stil ve süre. Bu değerler her yeni videoyu önceden doldurur; sonradan video başına değiştirilebilir.
5. **Bitti** — **Create my first video** yeni video sihirbazını açar, **Try a demo video** üretime hazır bir DEMO projesi oluşturur, **Go to Projects** proje listesine gider.

İstediğiniz an **Skip setup** ile atlayabilirsiniz. Sihirbazı sonradan yeniden açmak için **Settings → Setup wizard** bağlantısını kullanın.

## 4. API anahtarları ve DEMO modu

Hiç anahtar olmadan da Kumquat çalışır: **DEMO modu** yerel olarak üretilen yer tutucu görsellerle gerçek bir 1080×1920 MP4 üretir ve **hiçbir ücretli arama yapmaz**. macOS'te DEMO anlatımı sistem sesini (`say`) kullanır; diğer sistemlerde sentetik tondur.

Canlı çıktı için isteğe bağlı sağlayıcılar şunlardır. Hepsine ihtiyacınız yoktur: yazma modeli Topic to Video, araştırma ve metin düzenlemeleri için; fal.ai canlı görseller için; ElevenLabs canlı anlatım ve transkripsiyon için gerekir.

| Anahtar | Ne için kullanılır |
| --- | --- |
| `ANTHROPIC_API_KEY` | Senaryo, storyboard, araştırma, Polish copy ve stiller için Claude modelleri |
| `OPENROUTER_API_KEY` | Aynı yazma işleri için DeepSeek, MiniMax ve diğer OpenRouter modelleri |
| `FAL_KEY` | Görseller (fal.ai) |
| `ELEVENLABS_API_KEY` | Anlatım ve transkripsiyon (ElevenLabs) |
| `TREG_TOKEN` | Trend Radar'da TikTok trend araştırması — kendi treg.to token'ınız (isteğe bağlı) |

Anahtarları **Settings → API keys** bölümünden ekleyin, değiştirin veya kaldırın; ya da `.env` dosyasını elle düzenleyip yeniden başlatın. Anahtarlar `.env` dosyasına yazılır (yalnızca siz okuyabilirsiniz), sadece sunucuda okunur, tarayıcıda asla geri gösterilmez, veritabanına kaydedilmez ve loglanmaz. Settings'te bir anahtarı kaydetmek onu anında etkinleştirir; yeniden başlatma gerekmez. Yazma sağlayıcısını **Settings → Models** bölümünden seçin.

### Yerel modeller ve diğer sağlayıcılar

Yazma modeli için bulut API'si kullanmak zorunda değilsiniz:

- **Local model** — Ollama (`http://127.0.0.1:11434/v1`), LM Studio (`http://127.0.0.1:1234/v1`), llama.cpp (`http://127.0.0.1:8080/v1`) veya vLLM (`http://127.0.0.1:8000/v1`) gibi yerel bir OpenAI uyumlu sunucu. **Settings → Models** bölümünde **Local model** kartını seçin, sunucu adresini girin, **Discover models** düğmesine basın (ya da sunucunun listelediği model kimliğini yazın) ve **Save changes** düğmesine basın. Ollama, LM Studio ve llama.cpp için API anahtarı gerekmez; sunucunuz istiyorsa isteğe bağlı yerel anahtar alanına kaydedin. Yerel modellerde token başına maliyet $0'dır.
- **Other providers** — diğer tüm OpenAI uyumlu API'ler: Groq, Together, Mistral, xAI, doğrudan DeepSeek, OpenAI veya kendi barındırdığınız bir uç nokta. **Settings → Models** bölümünde **Other providers → Add provider** seçin; ad, sunucu adresi (base URL), model kimliği ve 1M token başına fiyatları girin, ardından **Add provider** düğmesine basın. API anahtarını anahtar alanına yapıştırın (`.env` dosyasına `KUMQUAT_PROVIDER_<AD>_API_KEY` olarak yazılır; kendi sunucunuz istemiyorsa boş bırakın) ve **Save changes** düğmesine basın. Sağlayıcılardan biri etkin olur; birden fazla ekleyip aralarında geçiş yapabilirsiniz.

Bilmeniz gerekenler:

- Web araştırması yalnızca Anthropic ve OpenRouter ile kullanılabilir. Yerel model veya diğer sağlayıcılarda Topic to Video modelin kendi bilgisinden taslak yazar ve her olgusal iddia onayınız için işaretlenir.
- Model JSON talimatlarına uymalıdır. Yerel modellerde 7B ve üzeri önerilir; yavaş makinelerde her çağrı bir dakikadan uzun sürebilir.
- Yerel veya diğer yazma sağlayıcısı yalnızca yazma modelini değiştirir. Görseller ve anlatım hâlâ `FAL_KEY` ve `ELEVENLABS_API_KEY` (veya DEMO modu) kullanır.
- **Discover models** `<base URL>/models` adresini çağırır ve ücretsizdir. Kayıtlı anahtarı yalnızca Kumquat'ın yönettiği sağlayıcı anahtarları için gönderir.

## 5. İlk videonuzu yapın

En hızlı başlangıç ücretsiz demodur: **Projects** sayfasını açın ve **Try the English demo** veya **Türkçe demo** düğmesine basın. Bu, storyboard'u hazır bir proje oluşturur; projeyi açın, üret düğmesine basın, DEMO iletişim kutusunu onaylayın ve worker'ın videonuzu oluşturmasını izleyin. Hiçbir ücret yansıtılmaz.

Kendi videonuzu yapmak için **New Video** düğmesine basın (veya aşağıdaki adımları izleyin):

1. **Mode** — nasıl başlayacağınızı seçin:
   - **Script to Video**: bitmiş bir senaryoyu yapıştırın. *Keep Original Script* varsayılan olarak açıktır; konuşulan metin asla yeniden yazılmaz.
   - **Topic to Video**: bir konu verin; yazma modeli anlatımı taslaklar, isterse web araştırması yapar ve yalnızca gerçekten bulduğu kaynakları kaynak gösterir.
   - **Document to Video**: `.md`, `.txt`, `.pdf` veya `.docx` yükleyin; metin yerelde çıkarılıp düzenlenebilir bir anlatım taslağına dönüştürülür. Taranmış PDF'ler OCR gerektirir; henüz desteklenmiyor.
   - **URL to Video**: herkese açık bir makale veya YouTube, Instagram Reels ya da TikTok bağlantısı yapıştırın (`yt-dlp` gerekir). Kumquat ödeme duvarını veya girişleri asla aşmaz; getirme başarısız olursa metni elle yapıştırın.
   - **Audio to Video**: kendi `.mp3` veya `.wav` kaydınızı getirin. Kaydınız esastır ve sentetik anlatımla asla değiştirilmez.
2. **Source** — metni ekleyin, dosyayı yükleyin veya bağlantıyı yapıştırın, ardından **Continue** düğmesine basın.
3. **Choose the look and sound** — stil, format, süre, altyazı, dil ve anlatım sesi seçin. Anahtarınız yoksa **DEMO mode** anahtarını açın. Devam etmeden önce sesi dinleyip onaylamanız gerekir; içerik dili de zorunludur.
4. **Choose the illustration model** — DEMO modunda kart ücretsizdir; canlı modda bir görsel modeli seçin (her biri görsel başına fiyatını gösterir) ve onaylayın.
5. **Review the narration** — gerekirse metni düzenleyin, ardından **Approve script & build storyboard** düğmesine basın. Bu adım ücretsizdir ve hiçbir şey üretmez.
6. **Your storyboard is ready** — storyboard düzenleyicisini açın.

Dil, ses ve görsel modeli her zaman sizin seçiminizdir; bunlar seçilmeden üretim başlamaz.

## 6. Düzenleyici, üretim ve dışa aktarma

Düzenleyicinin üç bölmesi vardır:

- **Storyboard** — sahneleri sürükleyip sıralayın, bölün veya birleştirin, tek bir sahneyi yeniden üretin. Her sahnenin kendi görsel istemi, geçişi, hareketi, stil geçersiz kılması, süresi ve isteğe bağlı yüklenen görseli vardır.
- **Önizleme** — dalga formu zaman çizelgesi ve güvenli alan kılavuzlarıyla canlı Remotion önizlemesi.
- **Sahne ayrıntıları** — seçili sahneyi düzenleyin.

Storyboard hazır olduğunda üretim için ana düğmeye basın:

- **DEMO projeleri** ücretsiz DEMO iletişim kutusunu açar; hiçbir sağlayıcı çağrılmaz.
- **Canlı projeler** önce kalem kalem maliyet tahminini gösterir. Tahmini onaylamanız ve bir **harcama üst sınırı** belirlemeniz gerekir; üretim bu sınırı aşacak hiçbir sağlayıcı çağrısından önce durur. Üretim için worker çevrimiçi olmalıdır.

Uzun işler ilerlemeyi gösterir; iptal edilip sürdürülebilir. Bir şey başarısız olursa hata projenin pipeline panelinde görünür.

Render bittiğinde düzenleyicideki **Export** menüsüyle şunları indirin:

- **MP4** (H.264 + AAC; 9:16 için 1080×1920, 16:9 için 1920×1080, seçtiğiniz kare hızında)
- **Subtitles · SRT**
- **Narration audio** (MP3)
- **Job manifest · JSON**
- **Project package · ZIP** (projeyi arşivlemek veya paylaşmak için gereken her şey)

## 7. Ayarlar

Kenar çubuğundan **Settings** bölümünü açın. Bölümler:

- **API keys** — sağlayıcı anahtarlarını ekleyin, test edin ve kaldırın.
- **Models** — yazma sağlayıcısı (Anthropic, OpenRouter, yerel model veya başka bir OpenAI uyumlu sağlayıcı) ve model kimliği, varsayılan görsel modeli, transkripsiyon modeli. Yerel ve diğer sağlayıcıların sunucu adresi, modeli, fiyatları ve anahtar alanları burada bulunur.
- **Voice** — varsayılan ses modeli, varsayılan ses kimlikleri ve hangi modellerin ses etiketlerini, hizalamayı desteklediği, istek başına kaç karakter kabul ettiği.
- **Unit prices** — maliyet önizlemeleri ve raporlarında kullanılan kendi fiyat tahminleriniz. Faturalandırmada esas olan sağlayıcıdır.
- **Cost ceilings and concurrency** — video ve toplu iş başına en fazla harcama, paralel işler, eşzamanlı görsel istekleri.
- **Output** — kare hızı, kalite (CRF), render iş parçacıkları, sesin altında müzik seviyesi, film greni.
- **Speaking pace and defaults** — İngilizce ve Türkçe için dakikadaki kelime sayısı; varsayılan dil, stil, format, süre ve altyazı stili.

Değişiklikler **Save changes** (veya `⌘S` / `Ctrl+S`) ile kaydedilir. Kaydedilmemiş değişikliklerle sayfadan ayrılmaya çalışırsanız Kumquat kaydetmek, vazgeçmek veya kalmak isteyip istemediğinizi sorar. Sayfa başlığındaki **Setup wizard** bağlantısı ilk kurulum sihirbazını yeniden açar.

## 8. Şablonlar, stiller, Trend Radar ve toplu üretim

- **Templates** — altı hazır şablon sihirbazı önceden doldurur (mod, stil, dil, süre, format, altyazı, başlık). Kısa bir formla kendi şablonunuzu oluşturun, hazır şablonu kopyalayın, JSON içe aktarın, dışa aktarın veya silin. **Use template** sihirbazı doldurulmuş olarak açar.
- **Style Library** — dört hazır stil ve kendi stilleriniz. Bir stili kelimelerle tarif edin, yazma modelinin genişletmesine izin verin (tıklamada bir küçük ücretli çağrı), JSON yapıştırın veya yükleyin, mevcut bir stili kopyalayın ya da bir görselden renk seçin. Stillerinizi düzenleyin, kopyalayın, dışa aktarın veya silin.
- **Trend Radar** — isteğe bağlı. Kendi `TREG_TOKEN` değerinizi yapıştırın, bir niş ve pazar girin; Kumquat TikTok trend aramalarını, etiketlerini ve popüler sesleri getirip kaynaklı video fikirlerine dönüştürür. Raporlar yerelde saklanır (son 30).
- **Batch from CSV** — toplu maliyet önizlemesi, en fazla harcama, paralellik sınırı, video başına ilerleme, hataları yeniden deneme ve dışa aktarma klasörüyle tek seferde çok sayıda video oluşturun.

## 9. Dosyalarınız ve gizlilik

Her şey proje klasöründe yaşar:

```
.env                 API anahtarlarınız (Settings yazar; yalnızca siz okuyabilirsiniz)
data/kumquat.db      SQLite veritabanı (projeler, sahneler, işler, varlıklar, ayarlar)
data/projects/<id>/  audio, images, render, exports, uploads, references, logs
data/batches/<id>/   dışa aktarılan toplu klasörler
data/logs/           başlatıcı ve uygulama logları
```

- **Giriş yoktur** ve iki süreç de yalnızca `127.0.0.1` adresini dinler. Kumquat'ı bir ağa veya internete **açmayın**.
- Sağlayıcı anahtarları yalnızca ait oldukları sağlayıcıya gönderilir; geri kalan her şey yerelde kalır.
- `data/` klasörünü ve `.env` dosyasını diğer proje klasörleriniz gibi yedekleyin.
- `data/` git tarafından yok sayılır. Demo MP4'ler yerelde üretilir ve depoya eklenmez.

## 10. Sorun giderme

| Sorun | Çözüm |
| --- | --- |
| Kenar çubuğu **Worker offline** diyor | Her şeyi `npm run dev` ile başlatın veya ikinci bir terminalde `npm run worker` çalıştırın. Üretim ve render worker'a ihtiyaç duyar. |
| **FFmpeg not found** | FFmpeg'i kurun ve terminali yeniden açın. `ffmpeg -version` ve `ffprobe -version` çalışmalı. Dosyalar başka yerdeyse `.env` içinde `FFMPEG_PATH` / `FFPROBE_PATH` ayarlayıp yeniden başlatın. |
| İlk render yavaş başlıyor | Remotion bir kez başsız Chrome indirir (yaklaşık 100 MB). Sonraki render'lar bunu yeniden kullanır. |
| 3000 portu kullanımda | Diğer süreci durdurun (macOS/Linux'ta `npm run stop`) veya başka bir portla başlatın: `PORT=3001 npm run dev` (PowerShell'de `$env:PORT=3001; npm run dev`). |
| macOS başlatıcı sunucuyu başlatmıyor | Proje klasörünü Masaüstü, Belgeler veya İndirilenler dışına taşıyın (macOS gizlilik koruması) ve `npm run install:launcher` komutunu yeniden çalıştırın. |
| DEMO anlatımı konuşma değil, ton | macOS dışında normaldir: sistem sesi yoktur. Gerçek anlatım için `ELEVENLABS_API_KEY` ekleyin veya macOS'te çalıştırın. |
| URL içe aktarımı başarısız | `yt-dlp` kurun (veya `YTDLP_PATH` ayarlayın), bağlantının herkese açık olduğundan emin olun ya da metni elle yapıştırın. |
| Taranmış PDF metin vermiyor | OCR henüz desteklenmiyor; metni anlatım adımına elle yapıştırın. |
| Bir anahtar reddedildi | Anahtarı sağlayıcının gösterdiği şekilde yapıştırın (tırnak veya boşluk olmadan), sonra **Test (free)** kullanın. |
| Canlı üretim düğmesi pasif | Önce dil, ses ve görsel modeli seçilip onaylanmalıdır; üretim için worker da çevrimiçi olmalıdır. |
| Yerel model hazır değil / bağlanamıyor | Sunucunun çalıştığından emin olun (örneğin `ollama list`), sunucu adresinin OpenAI uyumlu olduğunu (genelde `/v1` ile biter) ve model kimliğinin sunucuyla eşleştiğini kontrol edin. Bağlantıyı test etmek için **Discover models** düğmesine basın. |
| Diğer sağlayıcı 401 veya 404 veriyor | Sunucu adresini (genelde `/v1` ile biter) kontrol edin, anahtarı sağlayıcının anahtar alanına yapıştırıp Save'e, sonra **Save changes** düğmesine basın. Bazı sağlayıcılar gerçekten barındırdıkları bir model kimliği ister. |
| Windows: `npm run dev` başlamıyor | İki süreci ayrı terminallerde çalıştırın: `npm run dev:web` ve `npm run worker`. `PATH` üzerinde Node.js 22.5+ olduğundan emin olun (`node -v`). |

## 11. Yardım

- Hatalar ve öneriler: <https://github.com/ardakaano/kumquat/issues>
- Neyin yapıldığı, neyin yapılmadığı ve neyin doğrulandığı: [status.md](status.md)
- Mimari ve kararlar: [architecture.md](architecture.md), [decisions.md](decisions.md)
- Güvenlik bildirimleri: herkese açık bir issue açmak yerine [SECURITY.md](../SECURITY.md) izleyin.
