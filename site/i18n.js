/* Monvy · языки интерфейса: русский (исходный), English, Türkçe.
   Сайт написан на русском; этот файл переводит текст на странице на лету — и статичный, и тот,
   что приходит от бота и графика (тексты в DOM, подсказки, надписи на canvas, alert/confirm).
   Числа в строке не важны: «Тренд 4H: вниз…» и «Тренд 1H: вниз…» — одна запись (# вместо числа).
   Язык хранится в localStorage (monvy-lang). */
(function () {
  const LANGS = ['ru', 'en', 'tr'];
  let lang = 'ru';
  try { lang = localStorage.getItem('monvy-lang') || 'ru'; } catch (e) { /* приватный режим */ }
  if (!LANGS.includes(lang)) lang = 'ru';

  // [русский, English, Türkçe]. # — любое число (порядок чисел сохраняется).
  const D = [
    ["Белый фон", "White theme", "Beyaz tema"],
    ["Чёрный фон", "Black theme", "Siyah tema"],
    ["Фон", "Theme", "Tema"],
    // Доперевод: карта рынка, новости, сканер, журнал, статистика, Volume
    ["Бэктест", "Backtest", "Geriye dönük test"],
    ["Плановая проверка каждые 5 минут по будням.", "Scheduled check every 5 minutes on weekdays.", "Hafta içi her 5 dakikada bir planlı kontrol."],
    ["Проверка # мин назад", "Checked # min ago", "# dk önce kontrol edildi"],
    ["Данные устарели · # мин назад", "Data is stale · # min ago", "Veriler eski · # dk önce"],
    ["Нет данных агента", "No agent data", "Ajan verisi yok"],
    ["до закрытия", "closes in", "kapanışa"],
    ["откроется через", "opens in", "açılışa"],
    ["закрыта", "closed", "kapalı"],
    ["До #:#", "Until #:#", "Son: #:#"],
    ["# д", "#d", "#g"],
    ["перерывы # ч", "breaks # h", "aralar # sa"],
    ["Нет 24 свечей", "Fewer than 24 candles", "24 mum yok"],
    ["Нет связи", "No connection", "Bağlantı yok"],
    ["Обновить", "Refresh", "Yenile"],
    ["Изменение за 24 закрытые свечи H1, период указан на карточке (Ташкент). XAUUSD и NAS100: последние 24 торговые свечи, перерывы пропущены, разрыв цены после перерыва учтён. σ — стандартное отклонение доходностей между закрытиями. Для JPY использована обратная пара. Пропуски не заполняются.", "Change over 24 closed H1 candles, period shown on each tile (Tashkent). XAUUSD and NAS100: the last 24 trading candles, breaks skipped, the price gap after a break is included. σ is the standard deviation of close-to-close returns. JPY uses the inverse pair. Missing candles stay empty.", "24 kapalı H1 mumundaki değişim, dönem kartta yazılı (Taşkent). XAUUSD ve NAS100: son 24 işlem mumu, aralar atlanır, ara sonrası fiyat boşluğu dahildir. σ kapanışlar arası getirilerin standart sapmasıdır. JPY için ters parite kullanılır. Eksik mumlar doldurulmaz."],
    ["Сканер рынка · M5 → H4", "Market scanner · M5 → H4", "Piyasa tarayıcı · M5 → H4"],
    ["EMA 9/21 и закрытие. Пробой диапазона 10 свечей M5 при совпадении четырёх направлений. Время закрытия M5 по часам устройства. Аналитика без ордеров.", "EMA 9/21 and the close. A breakout of the 10-candle M5 range when all four directions agree. M5 close time by the device clock. Analysis only, no orders.", "EMA 9/21 ve kapanış. Dört yön aynı olduğunda 10 mumluk M5 aralığının kırılımı. M5 kapanış saati cihaz saatine göredir. Yalnızca analiz, emir yok."],
    ["Без пробоя по тренду", "No breakout with the trend", "Trend yönünde kırılım yok"],
    ["Пробой вверх", "Breakout up", "Yukarı kırılım"],
    ["Пробой вниз", "Breakout down", "Aşağı kırılım"],
    ["Только график", "Chart only", "Yalnızca grafik"],
    ["Ожидание…", "Waiting…", "Bekleniyor…"],
    ["Нет потока", "No live feed", "Canlı akış yok"],
    ["Снимок / нет связи", "Snapshot / offline", "Anlık görüntü / bağlantı yok"],
    ["Проверьте календарь", "Check the calendar", "Takvimi kontrol edin"],
    ["Только CPI, NFP и ФРС (USD)", "Only CPI, NFP and the Fed (USD)", "Yalnızca CPI, NFP ve Fed (USD)"],
    ["Новости Forex Factory", "Forex Factory news", "Forex Factory haberleri"],
    ["Календарь устарел", "Calendar is out of date", "Takvim güncel değil"],
    ["Календарь недоступен", "Calendar unavailable", "Takvim kullanılamıyor"],
    ["красных новостей нет", "no high-impact news", "yüksek etkili haber yok"],
    ["Нет событий по этому фильтру.", "No events for this filter.", "Bu filtreye uygun etkinlik yok."],
    ["через # мин", "in # min", "# dk sonra"],
    ["через # ч # мин", "in # h # min", "# sa # dk sonra"],
    ["Высокая", "High", "Yüksek"],
    ["Средняя", "Medium", "Orta"],
    ["Сегодня", "Today", "Bugün"],
    ["Неделя", "Week", "Hafta"],
    ["прогноз", "forecast", "beklenti"],
    ["пред.", "prev.", "önceki"],
    ["Время Ташкента", "Tashkent time", "Taşkent saati"],
    ["обновлено", "updated", "güncellendi"],
    ["файл выбран", "file selected", "dosya seçildi"],
    ["нет данных", "no data", "veri yok"],
    ["Календарь JSON", "Calendar JSON", "Takvim JSON"],
    ["XAUUSD · Deriv, тиковый объём. Демо агента · Binance PAXGUSDT. Цены могут отличаться от Exness.", "XAUUSD · Deriv, tick volume. Agent demo · Binance PAXGUSDT. Prices may differ from Exness.", "XAUUSD · Deriv, tik hacmi. Ajan demosu · Binance PAXGUSDT. Fiyatlar Exness'ten farklı olabilir."],
    ["Демо · расчёт золота по Binance PAXGUSDT", "Demo · gold calculated on Binance PAXGUSDT", "Demo · altın Binance PAXGUSDT ile hesaplanır"],
    ["демо", "demo", "demo"],
    ["По закрытию в Ташкенте. Без времени закрытия берём время сигнала. Для одной пары показан её вклад в общий результат.", "By closing time in Tashkent. If there is no closing time, the signal time is used. For a single pair, its share of the total result is shown.", "Taşkent kapanış saatine göre. Kapanış saati yoksa sinyal saati kullanılır. Tek parite için toplam sonuca katkısı gösterilir."],
    ["Просадка и сравнение", "Drawdown and comparison", "Düşüş ve karşılaştırma"],
    ["Демо с 16 декабря · золото по PAXGUSDT. Закрытые сделки, без спреда. Сессии по входу, UTC. При отсутствии времени исполнения используется время сигнала.", "Demo since 16 December · gold on PAXGUSDT. Closed trades, spread not included. Sessions by entry, UTC. If there is no fill time, the signal time is used.", "16 Aralık'tan beri demo · altın PAXGUSDT ile. Kapanan işlemler, spread hariç. Seanslar girişe göre, UTC. Gerçekleşme saati yoksa sinyal saati kullanılır."],
    ["Пара", "Pair", "Parite"],
    ["Сессия", "Session", "Seans"],
    ["выигрыш", "won", "kazanç"],
    ["итог", "total", "toplam"],
    ["макс. просадка", "max. drawdown", "maks. düşüş"],
    ["убытков подряд", "losses in a row", "art arda kayıp"],
    ["макс.", "max.", "maks."],
    ["Винрейт = TP / (TP + SL). Просадка по накопленному P&L.", "Win rate = TP / (TP + SL). Drawdown on cumulative P&L.", "Kazanma oranı = TP / (TP + SL). Düşüş birikimli K/Z üzerinden."],
    ["Мой журнал", "My journal", "Günlüğüm"],
    ["Хранится только в этом браузере, отдельно от демо.", "Stored only in this browser, separate from the demo.", "Yalnızca bu tarayıcıda, demodan ayrı saklanır."],
    ["Когда", "When", "Ne zaman"],
    ["Причина входа", "Entry reason", "Giriş nedeni"],
    ["Ошибки", "Mistakes", "Hatalar"],
    ["Результат, $", "Result, $", "Sonuç, $"],
    ["Записать", "Save", "Kaydet"],
    ["Демо с 16 декабря по выбранному инструменту, без спреда. Реальных сделок в MT5 нет. По каждой стратегии отдельно — на Главной.", "Demo since 16 December for the selected instrument, spread not included. There are no real MT5 trades. Each strategy is shown separately on Home.", "Seçili enstrüman için 16 Aralık'tan beri demo, spread hariç. MT5'te gerçek işlem yok. Her strateji ayrı ayrı Ana sayfada."],
    ["вклад с 16 декабря", "share since 16 December", "16 Aralık'tan beri katkı"],
    ["стоп #п", "stop #p", "stop #p"],
    ["выход по сигналу", "exit by signal", "çıkış sinyalle"],
    ["CVD-дивергенция, демо", "CVD divergence, demo", "CVD uyumsuzluğu, demo"],
    ["Справка", "Help", "Yardım"],
    ["График ICT и Volume для XAUUSD используют Deriv. Объём показывает число тиков. Демо агента использует PAXGUSDT на Binance. Это отдельные котировки.", "The ICT and Volume charts for XAUUSD use Deriv. Volume shows the number of ticks. The agent demo uses PAXGUSDT on Binance. These are separate quotes.", "XAUUSD için ICT ve Volume grafikleri Deriv kullanır. Volume tik sayısını gösterir. Ajan demosu Binance'teki PAXGUSDT'yi kullanır. Bunlar ayrı fiyatlardır."],
    ["Футпринт: объёмы покупок и продаж по ценам внутри каждой свечи, дисбалансы, крупные объёмы", "Footprint: buy and sell volume by price inside each candle, imbalances, large volume", "Footprint: her mumun içinde fiyata göre alış ve satış hacmi, dengesizlikler, büyük hacimler"],
    ["Отдалить", "Zoom out", "Uzaklaştır"],
    ["Избранное", "Favourite", "Favori"],
    ["ICT включить или выключить", "Turn ICT on or off", "ICT'yi aç veya kapat"],
    ["CVD включить или выключить", "Turn CVD on or off", "CVD'yi aç veya kapat"],
    ["Период", "Period", "Dönem"],
    ["Группировка", "Group by", "Gruplama"],
    ["Минимум", "Minimum", "En düşük"],
    ["максимум", "maximum", "en yüksek"],
    ["# закрытий", "# closed", "# kapanış"],
    ["# сд.", "# tr.", "# işl."],
    ["сделок #", "trades: #", "işlem: #"],
    ["С 2026-12-28", "From 2026-12-28", "2026-12-28 itibarıyla"],
    ["ожидает", "waiting", "bekliyor"],
    ["Разрешены только", "Allowed only:", "Yalnızca şunlar kullanılabilir:"],
    ["и https://компьютер.сеть.ts.net", "and https://computer.network.ts.net", "ve https://bilgisayar.ag.ts.net"],
    ["· # с", "· # s", "· # sn"],
    ["Прочее", "Other", "Diğer"],
    ["Без времени", "No time", "Saat yok"],
    ["Поздняя", "Late", "Geç"],
    ["Азия", "Asia", "Asya"],
    ["Тиков · #", "Ticks · #", "Tik · #"],
    ["Дисбаланс", "Imbalance", "Dengesizlik"],
    ["— футпринт: на каждой цене внутри свечи объёмы продаж (слева) и покупок (справа). Нажали, и он появляется на текущем виде за последние 2 часа; в узкой свече показывается одно число (у какой стороны больше), в широкой — обе колонки. Приблизьте свечу (двойной тап или два пальца), чтобы увидеть больше.", "— footprint: at every price inside a candle, sell volume (left) and buy volume (right). Tap it and it appears on the current view for the last 2 hours; a narrow candle shows one number (the larger side), a wide one shows both columns. Zoom in on a candle (double tap or two fingers) to see more.", "— footprint: mumun içindeki her fiyatta satış (solda) ve alış (sağda) hacmi. Dokununca mevcut görünümde son 2 saat için çıkar; dar mumda tek sayı (büyük olan taraf), geniş mumda iki sütun görünür. Daha fazlası için muma yakınlaşın (çift dokunuş veya iki parmak)."],
    ["— режим как в профессиональном футпринте: сплошные голубые (покупки) и розовые (продажи) ячейки, где одна сторона сильнее другой в 3 раза и больше; белая рамка — 3 таких уровня подряд; жёлтая рамка — самый объёмный уровень свечи; кольцо — очень крупный объём на цене.", "— professional footprint mode: solid blue (buy) and pink (sell) cells where one side is at least 3 times stronger than the other; a white frame means 3 such levels in a row; a yellow frame is the candle’s highest-volume level; a ring is very large volume at a price.", "— profesyonel footprint modu: bir tarafın diğerinden en az 3 kat güçlü olduğu yerde dolu mavi (alış) ve pembe (satış) hücreler; beyaz çerçeve art arda 3 böyle seviye; sarı çerçeve mumun en yüksek hacimli seviyesi; halka fiyattaki çok büyük hacim."],
    ["Deriv XAUUSD. Объём — число тиков за доступный период. Профиль и зона стоимости рассчитаны по этим тикам, VWAP взвешен по числу тиков. Первая свеча может быть неполной. Данные о сделках и стороне агрессора отсутствуют.", "Deriv XAUUSD. Volume is the number of ticks for the available period. The profile and value area are calculated from these ticks, VWAP is weighted by tick count. The first candle may be incomplete. There is no trade or aggressor-side data.", "Deriv XAUUSD. Volume, mevcut dönemdeki tik sayısıdır. Profil ve değer alanı bu tiklerden hesaplanır, VWAP tik sayısıyla ağırlıklıdır. İlk mum eksik olabilir. İşlem ve agresör tarafı verisi yoktur."],
    ["Объём дня с 00:00 UTC к среднему за 20 дней на то же время. Меньше 70% — тонкий рынок: уровни реагируют слабее, лучше меньше сделок.", "Today’s volume since 00:00 UTC versus the 20-day average at the same time. Below 70% is a thin market: levels react less, fewer trades are better.", "00:00 UTC'den beri günlük hacim, aynı saatteki 20 günlük ortalamaya göre. %70 altı ince piyasa: seviyeler daha zayıf tepki verir, daha az işlem daha iyidir."],
    ['Журнал не обновился. Показана последняя копия.', 'Journal update failed. Showing last copy.', 'Günlük güncellenemedi. Son kopya gösteriliyor.'],
    ['Журнал недоступен. Итоги не подтверждены.', 'Journal unavailable. Results unconfirmed.', 'Günlük kullanılamıyor. Sonuçlar doğrulanamadı.'],
    // Инструменты просмотра котировок, графика и отчётов
    ["Риск и лот", "Risk & lot", "Risk ve lot"],
    ["Развернуть", "Expand", "Genişlet"],
    ["Сессии · Ташкент", "Sessions · Tashkent", "Seanslar · Taşkent"],
    ["Выходной", "Weekend", "Hafta sonu"],
    ["Ориентировочные часы по будням с учётом летнего времени, без праздничных исключений. Точка отмечает активную сессию.", "Approximate weekday hours with daylight saving. Holidays excluded. A dot marks an active session.", "Yaz saati dahil tahmini hafta içi saatleri. Resmî tatiller hariç. Nokta aktif seansı gösterir."],
    ["Карта рынка · 24 ч", "Market map · 24h", "Piyasa haritası · 24 sa"],
    ["Сила валют к USD", "Strength vs USD", "USD karşısında döviz gücü"],
    ["Нет полных данных по валютам", "Incomplete currency data", "Döviz verileri eksik"],
    ["Нет 24 ч", "Missing 24h", "24 saat eksik"],
    ["Инструменты", "Tools", "Araçlar"],
    ["Exness · подключить MT5", "Exness · connect MT5", "Exness · MT5 bağla"],
    ["Exness · цена из MT5", "Exness · MT5 quote", "Exness · MT5 fiyatı"],
    ["Отдельный источник только для просмотра. Откройте MT5 и запустите модуль Monvy Quote на своём ПК. На iPhone нужен приватный HTTPS-адрес компьютера в Tailscale.", "Read-only, separate feed. Open MT5 and run Monvy Quote on your PC. On iPhone use your computer’s private Tailscale HTTPS address.", "Ayrı ve salt okunur veri. Bilgisayarınızda MT5’i açın ve Monvy Quote’u başlatın. iPhone’da bilgisayarınızın özel Tailscale HTTPS adresini kullanın."],
    ["Адрес модуля", "Module URL", "Modül adresi"],
    ["Отключить", "Disconnect", "Bağlantıyı kes"],
    ["Без логина и ключа бота. Адрес хранится до закрытия вкладки.", "No login or bot key. The address is saved until this tab closes.", "Giriş bilgisi ve bot anahtarı gerekmez. Adres sekme kapanana kadar saklanır."],
    ["Нет связи с MT5", "MT5 offline", "MT5 bağlantısı yok"],
    ["подключение…", "connecting…", "bağlanıyor…"],
    ["Спред", "Spread", "Makas"],
    ["Оповещения о цене", "Price alerts", "Fiyat uyarıları"],
    ["Одно срабатывание при выполнении условия по свежей цене. Только в открытой активной вкладке, при наличии потока. Время Ташкента.", "One alert per condition on fresh ticks. Requires an active, visible tab and a live feed. Tashkent time.", "Koşul gerçekleşince güncel fiyatla bir kez uyarır. Yalnızca açık, aktif sekmede ve canlı veri akışında çalışır. Taşkent saati."],
    ["Источник", "Source", "Kaynak"],
    ["Условие", "Condition", "Koşul"],
    ["Добавить", "Add", "Ekle"],
    ["Удалить", "Delete", "Sil"],
    ["Сначала подключите модуль Exness.", "Connect the Exness module first.", "Önce Exness modülünü bağlayın."],
    ["Оповещение создано", "Alert created", "Uyarı oluşturuldu"],
    ["Оповещение доступно до перезагрузки страницы", "Alert available until reload", "Uyarı sayfa yenilenene kadar geçerli"],
    ["Введите положительную цену. Максимум 30 записей.", "Enter a positive price. Limit of 30 alerts.", "Pozitif fiyat girin. En fazla 30 uyarı ekleyebilirsiniz."],
    ["достигнут уровень", "reached level", "ulaşılan seviye"],
    ["нет тиков", "no ticks", "tik yok"],
    ["тик # с назад", "tick # s ago", "son tik # sn önce"],
    ["устарело · # с", "stale · # s", "eski · # sn"],
    ["Калькулятор лота и риска", "Lot and risk calculator", "Lot ve risk hesaplayıcı"],
    ["Счёт в USD. Возьмите шаг, лимиты лота и стоимость тика убытка из спецификации инструмента вашего брокера. Линейный расчёт без комиссий, проскальзывания и проверки маржи.", "USD account. Enter lot step, volume bounds and tick value for a loss from your broker’s symbol specification. Linear estimate excluding fees, slippage and margin checks.", "USD hesabı. Lot adımını, hacim sınırlarını ve zarar durumunda tik değerini aracı kurumunuzun sembol özelliklerinden alın. Doğrusal tahmin, komisyon, kayma ve marj kontrolü içermez."],
    ["Рассчитать", "Calculate", "Hesapla"],
    ["Расчёт не меняет настройки и не отправляет ордер.", "This calculation does not change settings or send orders.", "Hesaplama ayarları değiştirmez ve emir göndermez."],
    ["Цена входа", "Entry price", "Giriş fiyatı"],
    ["Размер тика", "Tick size", "Tik büyüklüğü"],
    ["Тик на 1 лот, $", "Tick per 1 lot, $", "1 lot için tik, $"],
    ["Шаг лота", "Lot step", "Lot adımı"],
    ["Минимум, лот", "Min lots", "Min. lot"],
    ["Максимум, лот", "Max lots", "Maks. lot"],
    ["Проверьте числа, стоп и параметры инструмента.", "Check inputs, stop and instrument settings.", "Değerleri, stopu ve sembol ayarlarını kontrol edin."],
    ["Минимальный лот превышает заданный риск.", "Minimum lot exceeds the risk budget.", "Minimum lot risk sınırını aşıyor."],
    ["# лот · риск # $ из # $", "# lot · risk # $ of # $", "# lot · risk # $ / # $"],
    ["Загрузить календарь на этой вкладке", "Load calendar in this tab", "Bu sekmede takvim yükle"],
    ["Если расписание устарело, сохраните", "If out of date, save", "Takvim eskiyse kaydedin"],
    ["JSON этой недели", "this week’s JSON", "bu haftanın JSON dosyası"],
    ["и выберите файл. Данные останутся в браузере.", "and select it. Data stays in this browser.", "ve dosyayı seçin. Veriler tarayıcıda kalır."],
    ["Вернуть календарь сайта", "Restore site calendar", "Site takvimine dön"],
    ["Локальный файл · дата публикации не проверена", "Local file · publication date unverified", "Yerel dosya · yayın tarihi doğrulanmadı"],
    ["Нужен действующий недельный JSON Forex Factory.", "Select a current Forex Factory weekly JSON file.", "Güncel haftalık Forex Factory JSON dosyası gerekli."],
    ["ждём календарь", "loading calendar", "takvim yükleniyor"],
    ["Нет свежего календаря", "No recent calendar", "Güncel takvim yok"],
    ["Дальше по фильтру событий нет", "No more matching events", "Filtreye uygun başka etkinlik yok"],
    ["Фильтр статистики", "Filter statistics", "İstatistik filtresi"],
    ["Загрузка журнала…", "Loading journal…", "Günlük yükleniyor…"],
    ["Календарь результатов", "Results calendar", "Sonuç takvimi"],
    ["Предыдущий месяц", "Previous month", "Önceki ay"],
    ["Следующий месяц", "Next month", "Sonraki ay"],
    ["Сравнение периодов", "Compare periods", "Dönemleri karşılaştır"],
    ["По дням", "Daily", "Günlük"],
    ["По неделям с пн", "Weekly from Monday", "Haftalık, pazartesiden"],
    ["По месяцам", "Monthly", "Aylık"],
    ["Накопленный P&L", "Cumulative P&L", "Birikimli K/Z"],
    ["Демо-баланс · старт # $", "Demo balance · start # $", "Demo bakiye · başlangıç # $"],
    ["Нет закрытых сделок", "No closed trades", "Kapanan işlem yok"],
    ["Для # сделок без лота взят лот #. Итог расчётный.", "For # trades with no lot size, lot # was used. The result is an estimate.", "Lot bilgisi olmayan # işlem için # lot alındı. Sonuç tahminidir."],
    ["# закрытий · мин. # $ · макс. # $", "# closed · min. # $ · max. # $", "# kapanış · min. # $ · maks. # $"],
    ["Цвет показывает итог дня. Выберите дату для подробностей.", "Colour shows the daily result. Select a date for details.", "Renkler günün sonucunu gösterir. Ayrıntılar için tarih seçin."],
    ["Только выбранный инструмент. Общий баланс — в разделе «Все».", "Selected instrument only. Total balance is under All.", "Yalnızca seçili enstrüman. Toplam bakiye için Tümü'nü seçin."],
    ["До закрытия свечи", "Until candle closes", "Mum kapanışına kalan"],
    ["Нет истории Binance · повтор через # с", "No Binance history · retry in # s", "Binance geçmişi yok · # sn sonra tekrar denenecek"],

    // ── Навигация и общие ──
    ['Главная', 'Home', 'Ana sayfa'], ['Обзор', 'Overview', 'Genel bakış'], ['График', 'Chart', 'Grafik'],
    ['Бот', 'Bot', 'Bot'], ['AI Бот', 'AI Bot', 'AI Bot'], ['Сделки', 'Trades', 'İşlemler'], ['Статистика', 'Statistics', 'İstatistik'],
    ['Сигналы', 'Signals', 'Sinyaller'], ['Стратегии', 'Strategies', 'Stratejiler'], ['Настройки', 'Settings', 'Ayarlar'],
    ['Разделы', 'Sections', 'Bölümler'], ['Раздел', 'Section', 'Bölüm'], ['Назад', 'Back', 'Geri'], ['Закрыть', 'Close', 'Kapat'],
    ['Отмена', 'Cancel', 'İptal'], ['Готово', 'Done', 'Tamam'], ['Сохранить', 'Save', 'Kaydet'], ['Подключить', 'Connect', 'Bağla'],
    ['Нет', 'No', 'Yok'], ['Все', 'All', 'Tümü'], ['или', 'or', 'veya'], ['скоро', 'soon', 'yakında'], ['авто', 'auto', 'oto'], ['Авто', 'Auto', 'Oto'],
    ['Свернуть', 'Collapse', 'Daralt'], ['Свернуть меню', 'Collapse menu', 'Menüyü daralt'], ['Развернуть меню', 'Expand menu', 'Menüyü genişlet'],
    ['Открыть меню', 'Open menu', 'Menüyü aç'], ['● Онлайн', '● Online', '● Çevrimiçi'], ['Язык', 'Language', 'Dil'],
    ['Загрузка…', 'Loading…', 'Yükleniyor…'], ['Загружаю…', 'Loading…', 'Yükleniyor…'], ['Загружаю график…', 'Loading chart…', 'Grafik yükleniyor…'],
    ['Подключаюсь…', 'Connecting…', 'Bağlanıyor…'], ['Переподключаюсь…', 'Reconnecting…', 'Yeniden bağlanıyor…'],
    ['Нет данных', 'No data', 'Veri yok'], ['Нет данных от Binance', 'No data from Binance', 'Binance’tan veri yok'],
    ['Пусто', 'Empty', 'Boş'], ['только что', 'just now', 'az önce'], ['# мин назад', '# min ago', '# dk önce'], ['Сегодня, #:#', 'Today, #:#', 'Bugün, #:#'],
    ['Вчера, #:#', 'Yesterday, #:#', 'Dün, #:#'], ['#/# · подробнее', '#/# · details', '#/# · ayrıntılar'], ['подробнее', 'details', 'ayrıntılar'],
    ['Пауза', 'Pause', 'Duraklat'], ['Текст', 'Text', 'Metin'], ['Эмодзи', 'Emoji', 'Emoji'], ['Курсор', 'Cursor', 'İmleç'], ['Линейка', 'Ruler', 'Cetvel'],
    ['Уровень', 'Level', 'Seviye'], ['Линия тренда', 'Trend line', 'Trend çizgisi'], ['Прямоугольник', 'Rectangle', 'Dikdörtgen'], ['Фибоначчи', 'Fibonacci', 'Fibonacci'],
    ['Удалить рисунки', 'Delete drawings', 'Çizimleri sil'], ['Удалить все рисунки на этом графике?', 'Delete all drawings on this chart?', 'Bu grafikteki tüm çizimler silinsin mi?'],
    ['Текст на графике', 'Text on chart', 'Grafikte metin'], ['Что показать', 'What to show', 'Ne gösterilsin'], ['Вид графика', 'Chart view', 'Grafik görünümü'],
    ['Таймфрейм', 'Timeframe', 'Zaman dilimi'], ['Инструмент', 'Instrument', 'Enstrüman'], ['Индикаторы', 'Indicators', 'Göstergeler'], ['Приблизить', 'Zoom in', 'Yakınlaştır'],
    ['На весь экран', 'Full screen', 'Tam ekran'], ['График на весь экран', 'Full-screen chart', 'Tam ekran grafik'], ['Выйти из полного экрана', 'Exit full screen', 'Tam ekrandan çık'],
    ['Полный график', 'Full chart', 'Tam grafik'], ['Вернуть автомасштаб', 'Reset auto-scale', 'Otomatik ölçeğe dön'], ['Обновить анализ', 'Refresh analysis', 'Analizi yenile'],
    ['Золото', 'Gold', 'Altın'], ['День', 'Day', 'Gün'], ['дневки', 'daily', 'günlük'], ['недели', 'weekly', 'haftalık'], ['1ч', '1h', '1s'], ['4ч', '4h', '4s'],
    ['Токио', 'Tokyo', 'Tokyo'], ['Лондон', 'London', 'Londra'], ['Нью-Йорк PM', 'New York PM', 'New York PM'], ['Нью-Йорк', 'New York', 'New York'], ['Сидней', 'Sydney', 'Sidney'],
    ['Ташкент', 'Tashkent', 'Taşkent'],

    // ── Объём и Volume-страница ──
    ['Объём', 'Volume', 'Hacim'], ['Объёмы', 'Volumes', 'Hacimler'], ['+ Объём', '+ Volume', '+ Hacim'], ['Объём + MA', 'Volume + MA', 'Hacim + MA'],
    ['Дельта', 'Delta', 'Delta'], ['Дельта + CVD', 'Delta + CVD', 'Delta + CVD'], ['+ Дельта + CVD', '+ Delta + CVD', '+ Delta + CVD'],
    ['Дельта дня +#', 'Day delta +#', 'Günlük delta +#'], ['Дельта дня −#', 'Day delta −#', 'Günlük delta −#'], ['Дельта дня', 'Day delta', 'Günlük delta'],
    ['Закрыть панель объёма', 'Close volume panel', 'Hacim panelini kapat'], ['Закрыть панель дельты', 'Close delta panel', 'Delta panelini kapat'],
    ['Купили / продали', 'Bought / sold', 'Alınan / satılan'], ['Покупка', 'Buy', 'Alış'], ['Продажа', 'Sell', 'Satış'], ['Пок #', 'Buy #', 'Alış #'], ['Прод #', 'Sell #', 'Satış #'],
    ['Зона', 'Zone', 'Bölge'], ['Пузыри', 'Bubbles', 'Baloncuklar'], ['Поглощение', 'Absorption', 'Emilim'], ['Цифры', 'Numbers', 'Rakamlar'], ['Серая зона', 'Grey zone', 'Gri bölge'],
    ['Профиль', 'Profile', 'Profil'], ['Профиль справа', 'Profile on the right', 'Sağdaki profil'], ['Профиль объёма (Volume Profile)', 'Volume Profile', 'Hacim profili (Volume Profile)'],
    ['Дневной профиль и DVWAP', 'Daily profile and DVWAP', 'Günlük profil ve DVWAP'], ['Что на графике', 'What’s on the chart', 'Grafikte ne var'], ['Что на графике:', 'What’s on the chart:', 'Grafikte ne var:'],
    ['AMT · поток ордеров', 'AMT · order flow', 'AMT · emir akışı'], ['Volume · AMT', 'Volume · AMT', 'Volume · AMT'],
    ['Два пальца — зум · тянуть шкалу цен — сжать цену', 'Two fingers — zoom · drag the price scale — squeeze price', 'İki parmak — yakınlaştır · fiyat ölçeğini sürükle — fiyatı sıkıştır'],
    ['— зона стоимости дня (#% объёма). Верх —', '— the day’s value area (#% of volume). Top —', '— günün değer alanı (hacmin %#’i). Üst —'],
    [', низ —', ', bottom —', ', alt —'],
    ['— цена, где прошло больше всего объёма за день.', '— the price with the most volume traded today.', '— gün içinde en çok hacmin işlendiği fiyat.'],
    ['. Растёт ступеньками в течение дня. День начинается в #:# UTC (#:# Ташкент).', '. Moves in steps during the day. The day starts at #:# UTC (#:# Tashkent).', '. Gün boyunca basamak basamak değişir. Gün #:# UTC’de başlar (#:# Taşkent).'],
    ['продажи по рынку слева,', 'market sells on the left,', 'piyasa satışları solda,'],
    ['покупки справа. Яркие полоски — там, где одна сторона сильно перевешивает.', 'buys on the right. Bright bars — where one side clearly dominates.', 'alışlar sağda. Parlak çubuklar — bir tarafın belirgin üstün olduğu yerler.'],
    ['— крупные рыночные сделки: голубые — покупки, розовые — продажи. Больше пузырь — крупнее сделка.', '— large market trades: blue — buys, pink — sells. Bigger bubble — bigger trade.', '— büyük piyasa işlemleri: mavi — alış, pembe — satış. Büyük baloncuk — büyük işlem.'],
    ['— сильная агрессия в одну сторону, а свеча закрылась в другую: кто-то крупный встал лимитными заявками и всё «съел».', '— strong aggression one way, but the candle closed the other way: a big player absorbed it all with limit orders.', '— bir yönde güçlü agresyon, ama mum ters yönde kapandı: büyük bir oyuncu limit emirlerle hepsini “yuttu”.'],
    ['— футпринт: приблизьте свечу (двойной тап или два пальца), и на каждой цене появятся объёмы продаж × покупок. Есть только за последние ~# часа и вживую.', '— footprint: zoom into a candle (double-tap or two fingers) to see sell × buy volume at each price. Available for the last ~# hours and live only.', '— footprint: mumu yakınlaştırın (çift dokunma veya iki parmak), her fiyatta satış × alış hacmi görünür. Yalnızca son ~# saat ve canlı.'],
    ['Данные — токен PAXG на Binance (# PAXG = # унция золота). Цена почти как XAUUSD, а объёмы меньше, чем у настоящего золота. Это инструмент для анализа, не сигнал бота.', 'Data — PAXG token on Binance (# PAXG = # oz of gold). Price is close to XAUUSD, but volumes are smaller than real gold. This is an analysis tool, not a bot signal.', 'Veri — Binance’taki PAXG tokeni (# PAXG = # ons altın). Fiyat XAUUSD’ye çok yakın, hacimler gerçek altından düşük. Bu bir analiz aracıdır, bot sinyali değildir.'],
    ['Чистый график объёма без ICT: зона стоимости дня (VAH/POC/VAL), профиль покупок и продаж, крупные сделки, поглощение и цифры футпринта при приближении. Для ручного анализа — сигналов бота по нему пока нет.', 'A clean volume chart without ICT: the day’s value area (VAH/POC/VAL), buy and sell profile, large trades, absorption and footprint numbers when zoomed in. For manual analysis — no bot signals from it yet.', 'ICT’siz sade hacim grafiği: günün değer alanı (VAH/POC/VAL), alış-satış profili, büyük işlemler, emilim ve yakınlaştırınca footprint rakamları. Manuel analiz için — henüz bot sinyali yok.'],

    // ── Главная / обзор ──
    ['Торговый терминал: живые графики XAU/USD, Nasdaq и DXY, торговые сессии, теханализ, календарь и новости.', 'Trading terminal: live XAU/USD, Nasdaq and DXY charts, trading sessions, technical analysis, calendar and news.', 'İşlem terminali: canlı XAU/USD, Nasdaq ve DXY grafikleri, işlem seansları, teknik analiz, takvim ve haberler.'],
    ['⚡ Торговые сигналы', '⚡ Trading signals', '⚡ İşlem sinyalleri'], ['⚡ Торговый сигнал (AI)', '⚡ Trading signal (AI)', '⚡ İşlem sinyali (AI)'],
    ['Анализ AI', 'AI analysis', 'AI analizi'], ['Сигналы стратегий', 'Strategy signals', 'Strateji sinyalleri'], ['Прошлый сигнал', 'Previous signal', 'Önceki sinyal'],
    ['Последний сигнал: #, #:# · SELL', 'Last signal: #, #:# · SELL', 'Son sinyal: #, #:# · SELL'], ['Последний сигнал: #, #:# · BUY', 'Last signal: #, #:# · BUY', 'Son sinyal: #, #:# · BUY'],
    ['Последний сигнал:', 'Last signal:', 'Son sinyal:'], ['Цены по PAXG. Для MT#: стоп #п, тейк #п от входа.', 'Prices from PAXG. For MT#: stop #p, take #p from entry.', 'Fiyatlar PAXG’den. MT# için: girişten stop #p, kâr al #p.'],
    ['Агент ещё не присылал данных.', 'The agent hasn’t sent any data yet.', 'Ajan henüz veri göndermedi.'],
    ['Не удалось получить цены Binance.', 'Couldn’t get Binance prices.', 'Binance fiyatları alınamadı.'],
    ['Не удалось загрузить данные Binance. Проверьте интернет.', 'Couldn’t load Binance data. Check your internet.', 'Binance verileri yüklenemedi. İnternetinizi kontrol edin.'],
    ['Не удалось получить данные Binance. Проверьте интернет и нажмите на пару ещё раз.', 'Couldn’t get Binance data. Check your internet and tap the pair again.', 'Binance verileri alınamadı. İnternetinizi kontrol edip pariteye tekrar dokunun.'],
    ['PAXG · запасной', 'PAXG · backup', 'PAXG · yedek'],
    ['Авто-анализ по правилам курса, не совет. Решение и риск — ваши. Сначала проверяйте на демо.', 'Automated analysis by the course rules, not advice. The decision and risk are yours. Test on demo first.', 'Kurs kurallarına göre otomatik analiz, tavsiye değildir. Karar ve risk sizindir. Önce demoda deneyin.'],
    ['Авто-анализ по правилам курса, не совет. Решение и риск — ваши.', 'Automated analysis by the course rules, not advice. The decision and risk are yours.', 'Kurs kurallarına göre otomatik analiz, tavsiye değildir. Karar ve risk sizindir.'],

    // ── Сделка на графике / настройки ──
    ['Вход', 'Entry', 'Giriş'], ['Текущая', 'Current', 'Güncel'], ['Цена', 'Price', 'Fiyat'], ['Стоп', 'Stop', 'Stop'], ['Тейк', 'Take', 'Kâr al'], ['Лот', 'Lot', 'Lot'],
    ['Цель', 'Target', 'Hedef'], ['Риск', 'Risk', 'Risk'], ['Баланс', 'Balance', 'Bakiye'], ['Баланс, $', 'Balance, $', 'Bakiye, $'], ['Риск, %', 'Risk, %', 'Risk, %'],
    ['Лот (если всегда один)', 'Lot (if always the same)', 'Lot (hep aynıysa)'], ['Стоп, пипсов', 'Stop, pips', 'Stop, pip'], ['Тейк, пипсов (от–до)', 'Take, pips (from–to)', 'Kâr al, pip (min–maks)'],
    ['Звук при новом сетапе', 'Sound on a new setup', 'Yeni kurulumda ses'], ['Цена в MT# сейчас', 'Current price in MT#', 'MT#’teki güncel fiyat'], ['для поправки', 'for adjustment', 'düzeltme için'],
    ['Фиксированные стоп и тейк (золото, в пипсах). Выключено — стоп за экстремумом, не шире #п', 'Fixed stop and take (gold, in pips). Off — stop beyond the extreme, no wider than #p', 'Sabit stop ve kâr al (altın, pip). Kapalı — stop ekstremumun ötesinde, en fazla #p'],
    ['Риск, лот, стоп и тейк для расчёта сделки на графике. Хранятся только в этом браузере.', 'Risk, lot, stop and take for sizing the trade on the chart. Stored only in this browser.', 'Grafikteki işlemi hesaplamak için risk, lot, stop ve kâr al. Yalnızca bu tarayıcıda saklanır.'],
    ['Риск, лот, стоп и тейк — в Настройках →', 'Risk, lot, stop and take — in Settings →', 'Risk, lot, stop ve kâr al — Ayarlar’da →'],
    ['Настройках', 'Settings', 'Ayarlar'], ['— посчитаю деньги.', '— I’ll calculate the money.', '— parayı hesaplarım.'],
    ['Вход: по рынку', 'Entry: at market', 'Giriş: piyasadan'], ['Вход: лимит на #п ниже цены', 'Entry: limit #p below price', 'Giriş: fiyatın #p altında limit'], ['Вход: лимит на #п выше цены', 'Entry: limit #p above price', 'Giriş: fiyatın #p üstünde limit'],
    ['Стоп # пипсов', 'Stop # pips', 'Stop # pip'], ['Цель # пипсов', 'Target # pips', 'Hedef # pip'], ['пипсов', 'pips', 'pip'], ['$ по цене', '$ in price', '$ fiyat'],
    ['слишком мал для такого стопа: даже #.# лота риск', 'is too small for this stop: even #.# lot risks', 'bu stop için çok küçük: #.# lot bile riskli'],
    ['Тейк на ликвидности', 'Take at liquidity', 'Hedef likidite'],

    // ── Модель ICT: заголовки и проверки ──
    ['Сетапа нет · ищем лонг', 'No setup · looking for a long', 'Kurulum yok · long aranıyor'], ['Сетапа нет · ищем шорт', 'No setup · looking for a short', 'Kurulum yok · short aranıyor'],
    ['Сетапа нет · тренд неясен', 'No setup · trend unclear', 'Kurulum yok · trend belirsiz'],
    ['LONG · R:R # · ждём отката в зону', 'LONG · R:R # · waiting for a pullback into the zone', 'LONG · R:R # · bölgeye geri çekilme bekleniyor'],
    ['SHORT · R:R # · ждём отката в зону', 'SHORT · R:R # · waiting for a pullback into the zone', 'SHORT · R:R # · bölgeye geri çekilme bekleniyor'],
    ['LONG · R:R # · цена в зоне входа', 'LONG · R:R # · price is in the entry zone', 'LONG · R:R # · fiyat giriş bölgesinde'],
    ['SHORT · R:R # · цена в зоне входа', 'SHORT · R:R # · price is in the entry zone', 'SHORT · R:R # · fiyat giriş bölgesinde'],
    ['Сетап лонга есть, но вход выше POC — ждём цену дешевле', 'Long setup found, but entry is above POC — waiting for a cheaper price', 'Long kurulumu var, ama giriş POC üstünde — daha ucuz fiyat bekleniyor'],
    ['Сетап шорта есть, но вход ниже POC — ждём цену дороже', 'Short setup found, but entry is below POC — waiting for a higher price', 'Short kurulumu var, ama giriş POC altında — daha yüksek fiyat bekleniyor'],
    ['Сетап лонга есть, но стоп за экстремумом слишком широкий — пропускаем', 'Long setup found, but the stop beyond the extreme is too wide — skipping', 'Long kurulumu var, ama ekstremum ötesi stop çok geniş — atlanıyor'],
    ['Сетап шорта есть, но стоп за экстремумом слишком широкий — пропускаем', 'Short setup found, but the stop beyond the extreme is too wide — skipping', 'Short kurulumu var, ama ekstremum ötesi stop çok geniş — atlanıyor'],
    ['Сетап лонга есть, но цена в начале дня — ждём', 'Long setup found, but it’s the start of the day — waiting', 'Long kurulumu var, ama gün yeni başladı — bekleniyor'],
    ['Сетап шорта есть, но цена в начале дня — ждём', 'Short setup found, but it’s the start of the day — waiting', 'Short kurulumu var, ama gün yeni başladı — bekleniyor'],
    ['Сетап лонга есть, но цена не с той стороны DVWAP — ждём', 'Long setup found, but price is on the wrong side of DVWAP — waiting', 'Long kurulumu var, ama fiyat DVWAP’ın yanlış tarafında — bekleniyor'],
    ['Сетап шорта есть, но цена не с той стороны DVWAP — ждём', 'Short setup found, but price is on the wrong side of DVWAP — waiting', 'Short kurulumu var, ama fiyat DVWAP’ın yanlış tarafında — bekleniyor'],
    ['Тренд #H: вверх — структура вверх, цена выше EMA #, EMA # выше #', 'Trend #H: up — structure up, price above EMA #, EMA # above #', 'Trend #H: yukarı — yapı yukarı, fiyat EMA # üstünde, EMA # > #'],
    ['Тренд #H: вниз — структура вниз, цена ниже EMA #, EMA # ниже #', 'Trend #H: down — structure down, price below EMA #, EMA # below #', 'Trend #H: aşağı — yapı aşağı, fiyat EMA # altında, EMA # < #'],
    ['Тренд #H: вверх — структура вверх, цена выше EMA #', 'Trend #H: up — structure up, price above EMA #', 'Trend #H: yukarı — yapı yukarı, fiyat EMA # üstünde'],
    ['Тренд #H: вниз — структура вниз, цена ниже EMA #', 'Trend #H: down — structure down, price below EMA #', 'Trend #H: aşağı — yapı aşağı, fiyat EMA # altında'],
    ['Тренд старшего ТФ неясен', 'Higher-TF trend unclear', 'Üst zaman dilimi trendi belirsiz'], ['мало данных старшего ТФ', 'not enough higher-TF data', 'üst zaman dilimi verisi yetersiz'],
    ['Тренд старшего ТФ', 'Higher-TF trend', 'Üst ZD trendi'], ['старшего ТФ', 'higher TF', 'üst ZD'], ['Старший ТФ', 'Higher TF', 'Üst ZD'],
    ['структура вверх', 'structure up', 'yapı yukarı'], ['структура вниз', 'structure down', 'yapı aşağı'], ['структуры нет', 'no structure', 'yapı yok'],
    ['цена выше EMA #', 'price above EMA #', 'fiyat EMA # üstünde'], ['цена ниже EMA #', 'price below EMA #', 'fiyat EMA # altında'],
    ['EMA # выше #', 'EMA # above #', 'EMA # > #'], ['EMA # ниже #', 'EMA # below #', 'EMA # < #'], ['Тренд #H:', 'Trend #H:', 'Trend #H:'], ['Тренд #ч:', 'Trend #h:', 'Trend #s:'],
    ['Снята buy-side ликвидность #', 'Buy-side liquidity # swept', 'Buy-side likidite # alındı'], ['Снята sell-side ликвидность #', 'Sell-side liquidity # swept', 'Sell-side likidite # alındı'],
    ['FVG для входа #–#', 'FVG for entry #–#', 'Giriş için FVG #–#'], ['IFVG для входа #–#', 'IFVG for entry #–#', 'Giriş için IFVG #–#'],
    ['Тренд', 'Trend', 'Trend'], ['вверх', 'up', 'yukarı'], ['вниз', 'down', 'aşağı'], ['неясен', 'unclear', 'belirsiz'], ['выше', 'above', 'üstünde'], ['ниже', 'below', 'altında'],
    ['Снята buy-side ликвидность', 'Buy-side liquidity swept', 'Buy-side likidite alındı'], ['Снята sell-side ликвидность', 'Sell-side liquidity swept', 'Sell-side likidite alındı'],
    ['Ждём сбор buy-side ликвидности сверху', 'Waiting for a buy-side liquidity sweep above', 'Yukarıda buy-side likidite alımı bekleniyor'],
    ['Ждём сбор sell-side ликвидности снизу', 'Waiting for a sell-side liquidity sweep below', 'Aşağıda sell-side likidite alımı bekleniyor'],
    ['максимум прошлого дня', 'previous day high', 'önceki gün zirvesi'], ['минимум прошлого дня', 'previous day low', 'önceki gün dibi'],
    ['максимум прошлой недели', 'previous week high', 'önceki hafta zirvesi'], ['минимум прошлой недели', 'previous week low', 'önceki hafta dibi'],
    ['равные вершины', 'equal highs', 'eşit tepeler'], ['равные донья', 'equal lows', 'eşit dipler'],
    ['MSS (смена структуры)', 'MSS (market structure shift)', 'MSS (yapı değişimi)'], ['с импульсом', 'with displacement', 'itkili'], [', импульс слабый', ', weak displacement', ', itki zayıf'],
    ['Ждём слом структуры (MSS) с импульсом', 'Waiting for a structure break (MSS) with displacement', 'İtkili yapı kırılımı (MSS) bekleniyor'],
    ['для входа', 'for entry', 'giriş için'], ['Ждём FVG/IFVG после слома', 'Waiting for FVG/IFVG after the break', 'Kırılım sonrası FVG/IFVG bekleniyor'],
    ['Premium/discount: нет диапазона', 'Premium/discount: no range', 'Premium/discount: aralık yok'],
    ['Зона в discount (дёшево)', 'Zone in discount (cheap)', 'Bölge discount’ta (ucuz)'], ['Зона в premium (дорого)', 'Zone in premium (expensive)', 'Bölge premium’da (pahalı)'],
    ['Зона в premium — для лонга дорого', 'Zone in premium — expensive for a long', 'Bölge premium’da — long için pahalı'],
    ['Зона в discount — для шорта дёшево', 'Zone in discount — cheap for a short', 'Bölge discount’ta — short için ucuz'],
    ['DVWAP: день только начался — ждём # свечи', 'DVWAP: the day has just started — waiting for # candles', 'DVWAP: gün yeni başladı — # mum bekleniyor'],
    ['Цена выше DVWAP # — для шорта против дня', 'Price above DVWAP # — against the day for a short', 'Fiyat DVWAP # üstünde — short için günün tersine'],
    ['Цена ниже DVWAP # — для лонга против дня', 'Price below DVWAP # — against the day for a long', 'Fiyat DVWAP # altında — long için günün tersine'],
    ['Цена выше DVWAP #', 'Price above DVWAP #', 'Fiyat DVWAP # üstünde'], ['Цена ниже DVWAP #', 'Price below DVWAP #', 'Fiyat DVWAP # altında'],
    ['Вход ниже POC (дёшево)', 'Entry below POC (cheap)', 'Giriş POC altında (ucuz)'], ['Вход выше POC (дорого)', 'Entry above POC (expensive)', 'Giriş POC üstünde (pahalı)'],
    ['Вход выше POC # — для лонга дорого', 'Entry above POC # — expensive for a long', 'Giriş POC # üstünde — long için pahalı'],
    ['Вход ниже POC # — для шорта дёшево', 'Entry below POC # — cheap for a short', 'Giriş POC # altında — short için ucuz'],
    ['Сейчас киллзона:', 'Kill zone now:', 'Şu an kill zone:'],
    ['Сейчас не киллзона: лучше ждать Лондон или Нью-Йорк', 'Not a kill zone now: better wait for London or New York', 'Şu an kill zone değil: Londra veya New York’u beklemek daha iyi'],
    ['вне killzone', 'outside kill zone', 'kill zone dışında'],
    ['Последний сетап уже отработал: дошёл до цели', 'The last setup has already played out: hit the target', 'Son kurulum zaten sonuçlandı: hedefe ulaştı'],
    ['Последний сетап уже отработал: выбит по стопу', 'The last setup has already played out: stopped out', 'Son kurulum zaten sonuçlandı: stop oldu'],
    ['Ликвидность # ближе тейка — цена может развернуться там', 'Liquidity # is closer than the take — price may reverse there', 'Likidite # kâr al’dan yakın — fiyat orada dönebilir'],
    ['Фиксированный стоп ближе экстремума sweep — его могут выбить', 'The fixed stop is closer than the sweep extreme — it may get hit', 'Sabit stop sweep ekstremumundan yakın — vurulabilir'],
    ['Стоп за экстремумом в пределах лимита', 'Stop beyond the extreme is within the limit', 'Ekstremum ötesi stop limit içinde'],
    ['Стоп за экстремумом слишком широкий — пропускаем сигнал', 'Stop beyond the extreme is too wide — skipping the signal', 'Ekstremum ötesi stop çok geniş — sinyal atlanıyor'],
    ['ликвидность', 'liquidity', 'likidite'], ['Ликвидность', 'Liquidity', 'Likidite'], ['дёшево', 'cheap', 'ucuz'], ['дорого', 'expensive', 'pahalı'],
    ['лонг', 'long', 'long'], ['шорт', 'short', 'short'], ['цена в зоне входа', 'price is in the entry zone', 'fiyat giriş bölgesinde'], ['ждём отката в зону', 'waiting for a pullback into the zone', 'bölgeye geri çekilme bekleniyor'],

    // ── Бот / агент ──
    ['Бот активен', 'Bot is active', 'Bot aktif'], ['Ищет сетап', 'Looking for a setup', 'Kurulum arıyor'], ['Журнал бота', 'Bot log', 'Bot günlüğü'],
    ['Статистика агента', 'Agent statistics', 'Ajan istatistikleri'], ['Последняя проверка', 'Last check', 'Son kontrol'], ['Расписание', 'Schedule', 'Zamanlama'],
    ['каждый час, пн–пт', 'every hour, Mon–Fri', 'her saat, Pzt–Cum'], ['каждые # минут, пн–пт', 'every # minutes, Mon–Fri', 'her # dakikada, Pzt–Cum'],
    ['Стратегия', 'Strategy', 'Strateji'], ['Торговля в MT#', 'Trading in MT#', 'MT#’te işlem'], ['включена (демо)', 'on (demo)', 'açık (demo)'],
    ['выключена — ждёт MetaApi', 'off — waiting for MetaApi', 'kapalı — MetaApi bekleniyor'], ['Стоп / тейк', 'Stop / take', 'Stop / kâr al'],
    ['за экстремумом (до #п) / ликвидность ≥ #R', 'beyond the extreme (up to #p) / liquidity ≥ #R', 'ekstremum ötesi (en fazla #p) / likidite ≥ #R'],
    ['Лимиты', 'Limits', 'Limitler'], ['# сделки в день · −#% стоп', '# trades a day · −#% stop', 'günde # işlem · −%# stop'],
    ['Облачный агент торгует по своим настройкам: стоп за экстремумом (не шире #п), тейк — ближайшая ликвидность не меньше #R, только демо. Поменять их — напиши мне.', 'The cloud agent trades with its own settings: stop beyond the extreme (no wider than #p), take — the nearest liquidity of at least #R, demo only. To change them — message me.', 'Bulut ajanı kendi ayarlarıyla işlem yapar: stop ekstremumun ötesinde (en fazla #p), kâr al — en az #R olan en yakın likidite, yalnızca demo. Değiştirmek için bana yaz.'],
    ['Анализирует золото каждый час (пн–пт) и ищет точки входа.', 'Analyses gold every hour (Mon–Fri) and looks for entry points.', 'Altını her saat analiz eder (Pzt–Cum) ve giriş noktaları arar.'],
    ['Сделка: сигнала нет', 'Trade: no signal', 'İşlem: sinyal yok'], ['Сделка:', 'Trade:', 'İşlem:'], ['сигнала нет', 'no signal', 'sinyal yok'], ['Сигнала нет', 'No signal', 'Sinyal yok'], ['без сделки', 'no trade', 'işlem yok'],
    ['только сигнал: торговля выключена', 'signal only: trading is off', 'yalnızca sinyal: işlem kapalı'], ['сделка открыта', 'trade opened', 'işlem açıldı'],
    ['стоп #п · тейк #п · R:R # · только сигнал: торговля выключена', 'stop #p · take #p · R:R # · signal only: trading is off', 'stop #p · kâr al #p · R:R # · yalnızca sinyal: işlem kapalı'],
    ['стоп #п · тейк #п · R:R #', 'stop #p · take #p · R:R #', 'stop #p · kâr al #p · R:R #'], ['· стоп #п · тейк #п · R:R #', '· stop #p · take #p · R:R #', '· stop #p · kâr al #p · R:R #'],
    ['· стоп #п · тейк #п', '· stop #p · take #p', '· stop #p · kâr al #p'], ['Сигнал', 'Signal', 'Sinyal'], ['открыт', 'opened', 'açıldı'], ['Открыта сделка', 'Trade opened', 'İşlem açıldı'],
    ['🤖 Агент', '🤖 Agent', '🤖 Ajan'], ['Агент', 'Agent', 'Ajan'], ['Ошибка агента:', 'Agent error:', 'Ajan hatası:'],
    ['Итоги сигналов не обновлены:', 'Signal results not updated:', 'Sinyal sonuçları güncellenmedi:'],
    ['счёт не демо', 'account is not demo', 'hesap demo değil'], ['тип неизвестен', 'type unknown', 'tür bilinmiyor'], ['— агент торгует только на демо', '— the agent trades on demo only', '— ajan yalnızca demoda işlem yapar'],
    ['за день −#% или больше — до завтра без сделок', 'day loss −#% or more — no trades until tomorrow', 'günlük kayıp −%# veya fazla — yarına kadar işlem yok'],
    ['уже # сделки за день — лимит', 'already # trades today — limit reached', 'bugün zaten # işlem — limit doldu'],
    ['% или больше — до завтра без сделок', '% or more — no trades until tomorrow', '% veya fazla — yarına kadar işlem yok'], ['за день', 'for the day', 'gün içinde'],
    ['сделки за день — лимит', 'trades today — limit', 'işlem bugün — limit'], ['уже', 'already', 'zaten'],
    ['у агента уже есть открытая позиция или ордер', 'the agent already has an open position or order', 'ajanın zaten açık pozisyonu veya emri var'],
    ['пробный режим (--dry): заявка не отправлена', 'dry-run (--dry): order not sent', 'deneme modu (--dry): emir gönderilmedi'],
    ['заявка принята', 'order accepted', 'emir kabul edildi'], ['брокер отказал:', 'broker rejected:', 'aracı kurum reddetti:'], ['ошибка MetaApi:', 'MetaApi error:', 'MetaApi hatası:'],
    ['торговля включена, но не заданы MONVY_ACCOUNT и MONVY_METAAPI_HOST', 'trading is on, but MONVY_ACCOUNT and MONVY_METAAPI_HOST are not set', 'işlem açık, ama MONVY_ACCOUNT ve MONVY_METAAPI_HOST ayarlı değil'],
    ['в сделке — ждём SL или TP', 'in a trade — waiting for SL or TP', 'işlemde — SL veya TP bekleniyor'], ['ждём вход', 'waiting for entry', 'giriş bekleniyor'],
    ['В сделке — ждём TP или SL', 'In a trade — waiting for TP or SL', 'İşlemde — TP veya SL bekleniyor'], ['Ждём вход (лимит)', 'Waiting for entry (limit)', 'Giriş bekleniyor (limit)'],
    ['Отменён — цена не дошла до входа', 'Cancelled — price didn’t reach the entry', 'İptal — fiyat girişe ulaşmadı'], ['отменён', 'cancelled', 'iptal'],
    ['Итог считается…', 'Calculating the result…', 'Sonuç hesaplanıyor…'],
    ['Подключение', 'Connection', 'Bağlantı'], ['Подключить бота', 'Connect the bot', 'Botu bağla'], ['Адрес бота', 'Bot address', 'Bot adresi'], ['Ключ бота', 'Bot key', 'Bot anahtarı'],
    ['# символа', '# characters', '# karakter'], ['Свой сервер (необязательно)', 'Own server (optional)', 'Kendi sunucun (isteğe bağlı)'],
    ['Адрес и ключ показывает сервер в конце установки (команда', 'The server shows the address and key at the end of setup (command', 'Adres ve anahtarı sunucu kurulumun sonunda gösterir (komut'],
    ['). Они хранятся только в этом браузере.', '). They are stored only in this browser.', '). Yalnızca bu tarayıcıda saklanır.'],
    ['Открытые сделки', 'Open trades', 'Açık işlemler'], ['Открытых сделок нет', 'No open trades', 'Açık işlem yok'], ['История сделок', 'Trade history', 'İşlem geçmişi'],
    ['Закрытых сделок пока нет', 'No closed trades yet', 'Henüz kapanmış işlem yok'], ['Закрыть все сделки', 'Close all trades', 'Tüm işlemleri kapat'],
    ['Закрыть все открытые сделки бота по рынку?', 'Close all of the bot’s open trades at market?', 'Botun tüm açık işlemleri piyasadan kapatılsın mı?'], ['Да, закрыть', 'Yes, close', 'Evet, kapat'],
    ['Рынок', 'Market', 'Piyasa'], ['Сторона', 'Side', 'Yön'], ['Выход', 'Exit', 'Çıkış'], ['Причина', 'Reason', 'Neden'], ['Прибыль', 'Profit', 'Kâr'], ['Время', 'Time', 'Zaman'],
    ['Кто', 'Who', 'Kim'], ['Закрыта', 'Closed', 'Kapandı'], ['бот', 'bot', 'bot'], ['вы', 'you', 'siz'], ['открыт', 'open', 'açık'], ['ошибка', 'error', 'hata'],
    ['Неверный ключ', 'Wrong key', 'Yanlış anahtar'], ['Сигналов пока не было.', 'No signals yet.', 'Henüz sinyal yok.'],
    ['Сигналов пока не было. Они появятся, когда включим стратегии.', 'No signals yet. They’ll appear once strategies are enabled.', 'Henüz sinyal yok. Stratejiler açılınca görünecek.'],
    ['Агент пока следит только за золотом (XAUUSD).', 'For now the agent only watches gold (XAUUSD).', 'Ajan şimdilik yalnızca altını (XAUUSD) izliyor.'],
    ['Сигналов пока нет. Агент проверяет золото каждый час по будням и покажет здесь BUY/SELL, как только найдёт сетап.', 'No signals yet. The agent checks gold every hour on weekdays and will show BUY/SELL here as soon as it finds a setup.', 'Henüz sinyal yok. Ajan hafta içi her saat altını kontrol eder ve kurulum bulunca burada BUY/SELL gösterir.'],
    ['Live · опрос', 'Live · polling', 'Canlı · sorgu'],

    // ── Сигналы / статистика ──
    ['Демо-счёт · # $ · с # декабря', 'Demo account · # $ · since December #', 'Demo hesap · # $ · # Aralık’tan beri'],
    ['Сигналов: # · в сделке: # · ждут вход: # · отменено (вход не исполнился): #. Лот #: стоп за экстремумом, максимум #п = −# $.', 'Signals: # · in a trade: # · waiting for entry: # · cancelled (entry not filled): #. Lot #: stop beyond the extreme, max #p = −# $.', 'Sinyal: # · işlemde: # · giriş bekleyen: # · iptal (giriş gerçekleşmedi): #. Lot #: stop ekstremum ötesinde, maks #p = −# $.'],
    ['Счёт слит', 'Account blown', 'Hesap sıfırlandı'], ['Сделок', 'Trades', 'İşlem'], ['Сигналов', 'Signals', 'Sinyal'], ['Винрейт', 'Win rate', 'Kazanma oranı'], ['История', 'History', 'Geçmiş'],
    ['Доходность', 'Return', 'Getiri'], ['последние # дней', 'last # days', 'son # gün'], ['Проверок', 'Checks', 'Kontrol'], ['Покупок', 'Buys', 'Alış'], ['Продаж', 'Sells', 'Satış'],
    ['Прибыль, убытки и Win Rate появятся, когда агент начнёт торговать в MT# через MetaApi: результат сделок сообщает брокер. Сейчас считаются проверки и сигналы.', 'Profit, losses and win rate will appear once the agent starts trading in MT# via MetaApi: the broker reports trade results. For now checks and signals are counted.', 'Kâr, zarar ve kazanma oranı ajan MetaApi üzerinden MT#’te işlem yapmaya başlayınca görünecek: sonuçları aracı kurum bildirir. Şimdilik kontroller ve sinyaller sayılıyor.'],
    ['Загружаем сделки…', 'Loading trades…', 'İşlemler yükleniyor…'],

    // ── Стратегии ──
    ['Торговые стратегии', 'Trading strategies', 'İşlem stratejileri'], ['Готовые стратегии для разных рынков', 'Ready-made strategies for different markets', 'Farklı piyasalar için hazır stratejiler'],
    ['Стратегия ICT', 'ICT strategy', 'ICT stratejisi'], ['Рекомендуется', 'Recommended', 'Önerilen'],
    ['Трендовая стратегия по ICT: тренд #H, снятие ликвидности, MSS и вход от FVG. Определяет направление и точку входа.', 'ICT trend strategy: #H trend, liquidity sweep, MSS and entry from FVG. Finds the direction and the entry point.', 'ICT trend stratejisi: #H trend, likidite alımı, MSS ve FVG’den giriş. Yönü ve giriş noktasını belirler.'],
    ['Краткосрочная стратегия для быстрых сделок.', 'Short-term strategy for quick trades.', 'Hızlı işlemler için kısa vadeli strateji.'],
    ['Торговля от уровней поддержки и сопротивления.', 'Trading from support and resistance levels.', 'Destek ve direnç seviyelerinden işlem.'],
    ['Автоматические сделки в диапазоне, подходит для флэта.', 'Automated trades in a range, good for a flat market.', 'Aralıkta otomatik işlemler, yatay piyasa için uygun.'],
    ['Этот раздел добавим на следующих шагах.', 'This section is coming in the next steps.', 'Bu bölüm sonraki adımlarda eklenecek.'],

    ['Активные сделки бота', 'Bot’s active trades', 'Botun aktif işlemleri'], ['В сделке', 'In a trade', 'İşlemde'], ['Ждёт вход (лимит)', 'Waiting for entry (limit)', 'Giriş bekliyor (limit)'],
    ['Сейчас открытых сделок нет — бот ищет сетап.', 'No open trades right now — the bot is looking for a setup.', 'Şu an açık işlem yok — bot kurulum arıyor.'],
    ['Вход # · SL # · TP # · сейчас #', 'Entry # · SL # · TP # · now #', 'Giriş # · SL # · TP # · şimdi #'], ['Вход # · SL # · TP #', 'Entry # · SL # · TP #', 'Giriş # · SL # · TP #'], ['сейчас', 'now', 'şimdi'],
    ['Сетапы с графика (золото 1m, BTC, ETH) с 17.12 не торгуются: проверка на истории за 6 месяцев показала, что стабильный плюс даёт только золото 15m. Бот торгует золото 15m и 5m, лот 0.01–0.02.', 'Chart setups (gold 1m, BTC, ETH) are no longer traded since 17.12: a 6-month backtest showed a steady profit only on gold 15m. The bot trades gold 15m and 5m, lot 0.01–0.02.', 'Grafik kurulumları (altın 1m, BTC, ETH) 17.12’den beri işlem görmüyor: 6 aylık geçmiş testte istikrarlı kâr yalnızca altın 15m’de çıktı. Bot altın 15m ve 5m işlem yapar, lot 0.01–0.02.'],
    ['Пропустить', 'Skip', 'Geç'],
    ['Активные', 'Active', 'Aktif'], ['Активные: пока нет сделок.', 'Active: no trades yet.', 'Aktif: henüz işlem yok.'], ['Ожидание: пока нет сделок.', 'Waiting: no trades yet.', 'Bekleyen: henüz işlem yok.'], ['TP: пока нет сделок.', 'TP: no trades yet.', 'TP: henüz işlem yok.'], ['SL: пока нет сделок.', 'SL: no trades yet.', 'SL: henüz işlem yok.'], ['Отменённые: пока нет сделок.', 'Cancelled: no trades yet.', 'İptal edilenler: henüz işlem yok.'], ['Ожидание', 'Waiting', 'Bekleyen'], ['Отменённые', 'Cancelled', 'İptal edilenler'],
    ['В сделке · сейчас +# $ · стоп в Б/У', 'In trade · now +# $ · stop at BE', 'İşlemde · şu an +# $ · stop başabaşta'],
    ['В сделке · сейчас −# $ · стоп в Б/У', 'In trade · now −# $ · stop at BE', 'İşlemde · şu an −# $ · stop başabaşta'],
    ['стоп на +# $', 'stop at +# $', 'stop +# $'], ['Стоп в плюсе', 'Stop in profit', 'Kârda stop'],
    ['Стоп в плюсе · +# $ · +#R', 'Stop in profit · +# $ · +#R', 'Kârda stop · +# $ · +#R'],
    ['В сделке · сейчас +# $ · стоп на +# $', 'In trade · now +# $ · stop at +# $', 'İşlemde · şu an +# $ · stop +# $'],
    ['Все стратегии: когда прибыль сделки дошла до # $, стоп ставится на # $ ниже лучшей прибыли и идёт за ценой.', 'All strategies: once a trade is # $ in profit, the stop moves to # $ below its best profit and follows the price.', 'Tüm stratejiler: işlem kârı # $ olunca stop en iyi kârın # $ altına taşınır ve fiyatı izler.'],
    ["Вход # · #, #", "Entry # · #, #", "Giriş # · #, #"],
    ["Выход Б/У", "Exit at BE", "Başabaş çıkış"],
    ["Выход в плюс", "Exit in profit", "Kârla çıkış"],
    ["Закрыл ты", "Closed by you", "Sen kapattın"],
    ["Сейчас", "Now", "Şimdi"],
    ["Сделка ещё открыта", "Trade still open", "İşlem hâlâ açık"],
    ["Лучшая цена", "Best price", "En iyi fiyat"],
    ["Не удалось загрузить свечи. Закрой и открой ещё раз.", "Could not load candles. Close and open again.", "Mumlar yüklenemedi. Kapatıp yeniden aç."],
    ["Сделка была в плюсе до +# $ (#), потом цена вернулась ко входу. Стоп уже стоял на входе, поэтому # $.", "The trade was up to +# $ (#), then price returned to the entry. The stop was already at entry, so # $.", "İşlem +# $ (#) kâra ulaştı, sonra fiyat girişe döndü. Stop zaten girişteydi, bu yüzden # $."],
    ["Цена вернулась ко входу. Стоп уже стоял на входе, поэтому # $.", "Price returned to the entry. The stop was already at entry, so # $.", "Fiyat girişe döndü. Stop zaten girişteydi, bu yüzden # $."],
    ["До стопа сделка была в плюсе до +# $ (#).", "Before the stop the trade was up to +# $ (#).", "Stoptan önce işlem +# $ (#) kâra ulaştı."],
    ["Фиксированного тейка нет, выход по сигналу.", "No fixed take profit, exit by signal.", "Sabit kâr al yok, çıkış sinyale göre."],
    ["время Ташкента. На Deriv и в MT5 цены немного другие", "Tashkent time. Prices on Deriv and in MT5 differ slightly", "Taşkent saati. Deriv ve MT5 fiyatları biraz farklıdır"],
    ["Свечи бота", "Bot candles", "Bot mumları"], ["вход", "entry", "giriş"],
    ["Свечи", "Candles", "Mumlar"],
    ["Открыть живой график", "Open live chart", "Canlı grafiği aç"],
    ["Сделки бота", "Bot trades", "Bot işlemleri"],
    ["TP по сигналу", "TP by signal", "TP sinyale göre"],
    ["ждёт вход", "waiting for entry", "giriş bekliyor"],
    ["Идеи", "Ideas", "Fikirler"],
    ["ICT # и старые #", "ICT # and older #", "ICT # ve eski #"],
    ["Закрыто тобой: # · у бота без них # $", "Closed by you: # · bot without them # $", "Senin kapattığın: # · onlarsız bot # $"],
    ["Мои закрытия в Safari и в приложении", "My closes in Safari and in the app", "Safari ve uygulamadaki kapatmalarım"],
    ["Safari и приложение с иконки хранят их отдельно. Там, где закрывал: «Скопировать». Там, где их нет: вставь код и нажми «Добавить».", "Safari and the home screen app store them separately. Where you closed trades: “Copy”. Where they are missing: paste the code and tap “Add”.", "Safari ve ana ekran uygulaması bunları ayrı saklar. Kapattığın yerde: “Kopyala”. Eksik olan yerde: kodu yapıştır ve “Ekle”ye dokun."],
    ["Код", "Code", "Kod"],
    ["Здесь ручных закрытий нет.", "No manual closes here.", "Burada elle kapatma yok."],
    ["Код скопирован.", "Code copied.", "Kod kopyalandı."],
    ["Скопируй код из поля.", "Copy the code from the field.", "Kodu alandan kopyala."],
    ["Данные ещё загружаются, подожди пару секунд.", "Data is still loading, wait a few seconds.", "Veriler yükleniyor, birkaç saniye bekle."],
    ["Код не подходит. Скопируй его целиком.", "Invalid code. Copy all of it.", "Kod geçersiz. Tamamını kopyala."],
    ["Добавлено закрытий: #", "Closes added: #", "Eklenen kapatma: #"],
    ["Новых закрытий в коде нет.", "No new closes in the code.", "Kodda yeni kapatma yok."],
    ['Закрыть позицию', 'Close position', 'Pozisyonu kapat'], ['Отменить ордер', 'Cancel order', 'Emri iptal et'], ['Ордер отменён вручную', 'Order cancelled manually', 'Emir elle iptal edildi'],
    ['Закрыто вручную по # · +# $', 'Closed manually at # · +# $', 'Elle kapatıldı: # · +# $'], ['Закрыто вручную по # · −# $', 'Closed manually at # · −# $', 'Elle kapatıldı: # · −# $'], ['Закрыто вручную по # · # $', 'Closed manually at # · # $', 'Elle kapatıldı: # · # $'],
    ['Нет текущей цены — подожди пару секунд и нажми ещё раз.', 'No current price — wait a couple of seconds and tap again.', 'Güncel fiyat yok — birkaç saniye bekleyip tekrar dokun.'],
    ['лот #', 'lot #', 'lot #'],
    ['ICT выключен — новые сигналы не показываются и не считаются. Открытые сделки доводятся до TP/SL.', 'ICT is off — new signals are not shown or counted. Open trades run to TP/SL.', 'ICT kapalı — yeni sinyaller gösterilmez ve sayılmaz. Açık işlemler TP/SL’ye kadar sürer.'],
    ["Проверяет золото каждые # минут (пн–пт) и ищет точки входа.", "Checks gold every # minutes (Mon–Fri) and looks for entries.", "Altını her # dakikada kontrol eder (Pzt–Cum) ve giriş arar."],
    ["ICT, CVD 1h и 4h, пробой 4h, EMA 1h", "ICT, CVD 1h and 4h, breakout 4h, EMA 1h", "ICT, CVD 1sa ve 4sa, kırılım 4sa, EMA 1sa"],
    ["выключена — демо-учёт", "off — demo tracking", "kapalı — demo takip"],
    ["Стоп и тейк", "Stop and target", "Stop ve hedef"],
    ["у каждой стратегии свои", "each strategy has its own", "her stratejinin kendine ait"],
    ["Цель дня", "Daily goal", "Günlük hedef"],
    ["+40 $ (кроме 4h и EMA)", "+$40 (except 4h and EMA)", "+40 $ (4sa ve EMA hariç)"],
    ["Результат по стратегиям", "Results by strategy", "Stratejilere göre sonuç"],
    ["Демо-счёт с 16 декабря, без спреда. Винрейт — без сделок в Б/У.", "Demo account since 16 December, spread not included. Win rate excludes breakeven trades.", "16 Aralık’tan beri demo hesap, spread hariç. Kazanma oranına başabaş işlemler dahil değil."],
    ["Идеи 1m (выключены)", "1m ideas (off)", "1m fikirleri (kapalı)"],
    ["ICT 15m и старые 5m", "ICT 15m and past 5m", "ICT 15m ve eski 5m"],
    ["Пробой 4h", "Breakout 4h", "Kırılım 4sa"],
    ["CVD 15m (выключен)", "CVD 15m (off)", "CVD 15m (kapalı)"],
    ["Другие", "Other", "Diğer"],
    ["в сделке: #", "open: #", "açık: #"],
    ["По золоту, только демо-счёт", "Gold, demo account only", "Altın, yalnızca demo hesap"],
    ["Все стратегии вместе, демо-счёт с 16 декабря, без спреда. Реальных сделок в MT5 нет. По каждой стратегии отдельно — на Главной.", "All strategies together, demo account since 16 December, spread not included. No real MT5 trades. Each strategy separately is on Home.", "Tüm stratejiler birlikte, 16 Aralık’tan beri demo hesap, spread hariç. MT5’te gerçek işlem yok. Her strateji ayrı ayrı Ana sayfada."],
    ["Сигналов пока нет. Агент проверяет золото каждые # минут по будням и покажет здесь BUY/SELL, как только найдёт сетап.", "No signals yet. The agent checks gold every # minutes on weekdays and will show BUY/SELL here once it finds a setup.", "Henüz sinyal yok. Ajan hafta içi her # dakikada altını kontrol eder ve kurulum bulunca burada BUY/SELL gösterir."],
    ["Кроме ICT на демо работают: CVD #h и #h, пробой #h и EMA #h. Идеи с графика #m выключены #: #% винрейт, −# $. Их правила — в «Стратегиях», результат каждой — на Главной. Сетапы BTC и ETH не торгуются.", "Besides ICT, the demo runs CVD #h and #h, breakout #h and EMA #h. #m chart ideas were turned off on #: #% win rate, −$#. Rules are in Strategies, results on Home. BTC and ETH setups are not traded.", "ICT dışında demoda CVD #sa ve #sa, kırılım #sa ve EMA #sa çalışır. #m grafik fikirleri # tarihinde kapatıldı: %# kazanma, −# $. Kurallar Stratejiler’de, sonuçlar Ana sayfada. BTC ve ETH işlem görmez."],
    ["Бот ищет сделки по золоту (XAUUSD) и ведёт их на демо-счёте. Главная стратегия — ICT с фильтрами объёма.", "The bot looks for gold (XAUUSD) trades and tracks them on a demo account. The main strategy is ICT with volume filters.", "Bot altında (XAUUSD) işlem arar ve demo hesapta takip eder. Ana strateji hacim filtreli ICT’dir."],
    ["Лот ICT — 0.02, а если стоп широкий — 0.01. Остальные стратегии — 0.01. Демо-счёт на сайте считается от 100 $ с 16 декабря.", "ICT lot is 0.02, or 0.01 when the stop is wide. Other strategies use 0.01. The site demo account starts at $100 from 16 December.", "ICT lotu 0.02, stop genişse 0.01. Diğer stratejiler 0.01. Sitedeki demo hesap 16 Aralık’tan itibaren 100 $ ile başlar."],
    ['Золото: 4h и EMA 1h', 'Gold: 4h and EMA 1h', 'Altın: 4sa ve EMA 1sa'],
    ['EMA 1h: вход, когда EMA20 пересекла EMA100. Стоп 3 ATR, фиксированного тейка нет — выход на обратном пересечении. Лот 0.01.', 'EMA 1h: enter when EMA20 crosses EMA100. Stop 3 ATR, no fixed target — exit on the opposite cross. Lot 0.01.', 'EMA 1sa: EMA20, EMA100’ü kesince giriş. Stop 3 ATR, sabit hedef yok — ters kesişimde çıkış. Lot 0.01.'],
    ['Пробой: свеча 4h закрылась за границей 20 прошлых свечей по тренду EMA200. Стоп 2 ATR, фиксированного тейка нет — выход, когда цена закроется за каналом в обратную сторону.', 'Breakout: a 4h candle closes beyond the last 20 candles in the EMA200 trend direction. Stop 2 ATR, no fixed target — exit when price closes beyond the opposite side of the channel.', 'Kırılım: 4sa mumu, EMA200 trendi yönünde son 20 mumun dışında kapanır. Stop 2 ATR, sabit hedef yok — fiyat kanalın karşı tarafında kapanınca çıkış.'],
    ['CVD 4h: дивергенция только по тренду EMA200, стоп за свингом, тейк 2R. Лот 0.01.', 'CVD 4h: divergence only with the EMA200 trend, stop beyond the swing, 2R target. Lot 0.01.', 'CVD 4sa: yalnızca EMA200 trendi yönünde uyumsuzluk, stop swingin ötesinde, hedef 2R. Lot 0.01.'],
    ['Честно: на отложенном годе пробой дал +857 $ (20 сделок), CVD +906 $ (28 сделок), EMA +991 $ (77 сделок), но сделок мало и удачу исключить нельзя. Стоп большой — обычно 50–70 $, бывает до 180 $.', 'Honest note: on the held-out year the breakout made +$857 (20 trades), CVD +$906 (28 trades) and EMA +$991 (77 trades), but that is few trades and luck cannot be ruled out. Stops are wide — usually $50–70, up to $180.', 'Dürüst not: ayrılmış yılda kırılım +857 $ (20 işlem), CVD +906 $ (28 işlem), EMA +991 $ (77 işlem) kazandı; ancak işlem sayısı az, şans olasılığı dışlanamaz. Stop geniş — genelde 50–70 $, en çok 180 $.'],
    ['по сигналу', 'by signal', 'sinyale göre'], ['Пробой', 'Breakout', 'Kırılım'],
    ['Выход по сигналу · +# $ · +#R', 'Signal exit · +# $ · +#R', 'Sinyal çıkışı · +# $ · +#R'], ['Выход по сигналу · −# $ · −#R', 'Signal exit · −# $ · −#R', 'Sinyal çıkışı · −# $ · −#R'],
    ['CVD-дивергенция (1h)', 'CVD divergence (1h)', 'CVD uyumsuzluğu (1sa)'],
    ['эксперимент', 'experimental', 'deneysel'],
    ['Золото 1h: CVD делает новый экстремум, а цена нет («поглощение») — вход против движения, стоп за свингом (до 18 $), тейк 2R, лот 0.01. Только демо-счёт.', 'Gold 1h: CVD makes a new extreme but price does not (absorption) — enter against the move, stop beyond the swing (up to $18), 2R target, lot 0.01. Demo account only.', 'Altın 1sa: CVD yeni uç yapar, fiyat yapmaz (emilim) — harekete karşı giriş, stop swingin ötesinde (en çok 18 $), hedef 2R, lot 0.01. Yalnızca demo.'],
    ['Честно: на истории 2023–2024 стратегия была в минусе (−190 и −238 $), с 2025 в плюсе (+422, +339, +180 $), просадка около 200 $. Результат нестабилен.', 'Honest note: in 2023–2024 backtests it lost (−$190 and −$238), since 2025 it gained (+$422, +$339, +$180), drawdown about $200. Results are unstable.', 'Dürüst not: geçmişte 2023–2024 zararda (−190 ve −238 $), 2025\'ten beri kârda (+422, +339, +180 $), düşüş yaklaşık 200 $. Sonuç kararsız.'],
    ['CVD выключен — новые сделки не показываются и не считаются.', 'CVD is off — new trades are not shown or counted.', 'CVD kapalı — yeni işlemler gösterilmez ve sayılmaz.'],
    ['CVD включён — бот ищет дивергенции на золоте 1h и 4h (демо).', 'CVD is on — the bot looks for divergences on gold 1h and 4h (demo).', 'CVD açık — bot altın 1sa ve 4sa üzerinde uyumsuzluk arar (demo).'],
    ['15m выключен 25.12: на истории результат около нуля или в минусе. Старые сделки 15m остались в статистике.', '15m switched off on 25 Dec: backtests were around zero or negative. Past 15m trades stay in the statistics.', '15dk 25.12’de kapatıldı: geçmiş testlerde sonuç sıfıra yakın veya zararda. Eski 15dk işlemleri istatistikte kalır.'],
    ['ICT включён — бот ищет сетапы на золоте 15m.', 'ICT is on — the bot looks for setups on gold 15m.', 'ICT açık — bot altın 15m’de kurulum arar.'],
    ['ICT выключен — новые сигналы не показываются. Включить: Стратегии → Smart Trend.', 'ICT is off — new signals are not shown. Turn on: Strategies → Smart Trend.', 'ICT kapalı — yeni sinyaller gösterilmez. Açmak için: Stratejiler → Smart Trend.'], ['выкл', 'off', 'kapalı'],
    ['Б/У', 'BE', 'BE'], ['Б/У: пока нет сделок.', 'BE: no trades yet.', 'BE: henüz işlem yok.'], ['Б/У — стоп был на входе · # $', 'BE — stop was at entry · # $', 'BE — stop girişteydi · # $'],
    ['Цель дня взята · до завтра без сделок', 'Daily goal reached · no trades until tomorrow', 'Günlük hedef tamam · yarına kadar işlem yok'],
    ['Цель дня +# $ — потом до завтра без новых сделок · прибыль больше #R → стоп в Б/У · прибыль от # $ → стоп на # $ ниже лучшей · у 4h и EMA свои правила. Сегодня: +# $', 'Daily goal +# $ — then no new trades until tomorrow · profit over #R → stop to breakeven · profit from # $ → stop # $ below the best · 4h and EMA have their own rules. Today: +# $', 'Günlük hedef +# $ — sonra yarına kadar yeni işlem yok · kâr #R üstünde → stop başabaşa · kâr # $’dan itibaren → stop en iyi kârın # $ altında · 4sa ve EMA kendi kurallarıyla. Bugün: +# $'],
    ['Цель дня +# $ — потом до завтра без новых сделок · прибыль больше #R → стоп в Б/У · прибыль от # $ → стоп на # $ ниже лучшей · у 4h и EMA свои правила. Сегодня: −# $', 'Daily goal +# $ — then no new trades until tomorrow · profit over #R → stop to breakeven · profit from # $ → stop # $ below the best · 4h and EMA have their own rules. Today: −# $', 'Günlük hedef +# $ — sonra yarına kadar yeni işlem yok · kâr #R üstünde → stop başabaşa · kâr # $’dan itibaren → stop en iyi kârın # $ altında · 4sa ve EMA kendi kurallarıyla. Bugün: −# $'],
    ['Цель дня +# $ — потом до завтра без новых сделок · прибыль больше #R → стоп в Б/У · прибыль от # $ → стоп на # $ ниже лучшей · у 4h и EMA свои правила. Сегодня: # $', 'Daily goal +# $ — then no new trades until tomorrow · profit over #R → stop to breakeven · profit from # $ → stop # $ below the best · 4h and EMA have their own rules. Today: # $', 'Günlük hedef +# $ — sonra yarına kadar yeni işlem yok · kâr #R üstünde → stop başabaşa · kâr # $’dan itibaren → stop en iyi kârın # $ altında · 4sa ve EMA kendi kurallarıyla. Bugün: # $'],
    ['Цель дня +# $ — потом до завтра без новых сделок · прибыль больше #R → стоп в Б/У · прибыль от # $ → стоп на # $ ниже лучшей · у 4h и EMA свои правила. Сегодня: +# $ · цель взята ✓', 'Daily goal +# $ — then no new trades until tomorrow · profit over #R → stop to breakeven · profit from # $ → stop # $ below the best · 4h and EMA have their own rules. Today: +# $ · goal reached ✓', 'Günlük hedef +# $ — sonra yarına kadar yeni işlem yok · kâr #R üstünde → stop başabaşa · kâr # $’dan itibaren → stop en iyi kârın # $ altında · 4sa ve EMA kendi kurallarıyla. Bugün: +# $ · hedef tamam ✓'],
    ['В сделке · сейчас +# $', 'In trade · now +# $', 'İşlemde · şu an +# $'], ['В сделке · сейчас −# $', 'In trade · now −# $', 'İşlemde · şu an −# $'],
    ['с графика', 'from chart', 'grafikten'], ['сделка с графика сайта', 'trade from the site chart', 'site grafiğinden işlem'],
    ['SHORT · R:R # · сделка с графика (#m)', 'SHORT · R:R # · trade from the chart (#m)', 'SHORT · R:R # · grafikten işlem (#m)'], ['LONG · R:R # · сделка с графика (#m)', 'LONG · R:R # · trade from the chart (#m)', 'LONG · R:R # · grafikten işlem (#m)'],
    // ── Настройки: «Как работает бот» ──
    ["Как работает бот", "How the bot works", "Bot nasıl çalışır"],
    ["Что бот знает и по каким правилам решает. Всё ниже — ровно то, что записано в его коде.", "What the bot knows and the rules it decides by. Everything below is exactly what is written in its code.", "Botun ne bildiği ve hangi kurallarla karar verdiği. Aşağıdaki her şey tam olarak kodunda yazanlardır."],
    ["Коротко", "In short", "Kısaca"],
    ["Бот торгует золото (XAUUSD) по стратегии ICT и проверяет её фильтрами объёма.", "The bot trades gold (XAUUSD) with the ICT strategy and checks it with volume filters.", "Bot altında (XAUUSD) ICT stratejisiyle işlem yapar ve bunu hacim filtreleriyle kontrol eder."],
    ["Каждые 5 минут по будням он смотрит график 15m. Если все условия совпали — даёт сигнал BUY или SELL со входом, стопом и тейком.", "Every 5 minutes on weekdays it looks at the 15m chart. If all conditions line up, it gives a BUY or SELL signal with entry, stop and take.", "Hafta içi her 5 dakikada bir 15m grafiğe bakar. Tüm koşullar sağlanırsa giriş, stop ve kâr al ile BUY veya SELL sinyali verir."],
    ["Если хоть одно главное условие не выполнено — сделки нет. Бот не угадывает и не входит «на всякий случай».", "If even one main condition is not met, there is no trade. The bot doesn’t guess and doesn’t enter “just in case”.", "Ana koşullardan biri bile sağlanmazsa işlem yok. Bot tahmin etmez ve “ne olur ne olmaz” diye girmez."],
    ["ICT: шаги до сделки", "ICT: steps to a trade", "ICT: işleme giden adımlar"],
    ["Тренд 4H. Бот смотрит структуру 4H (новые максимумы или минимумы), цену относительно EMA # и EMA # относительно EMA #. Нужно, чтобы минимум # из # указывали в одну сторону, а третий не был против. Тренд вверх — ищем только лонг, вниз — только шорт, неясен — не торгуем.", "4H trend. The bot looks at the 4H structure (new highs or lows), price versus EMA # and EMA # versus EMA #. At least # of # must point the same way and the third must not oppose. Trend up — only longs, down — only shorts, unclear — no trading.", "4H trend. Bot 4H yapısına (yeni tepeler veya dipler), fiyatın EMA #’ye ve EMA #’nin EMA #’ye göre konumuna bakar. en az #/# aynı yönü göstermeli, üçüncüsü ters olmamalı. Trend yukarı — sadece long, aşağı — sadece short, belirsiz — işlem yok."],
    ["Ликвидность. Это места, где стоят чужие стопы: swing high и swing low, равные вершины и донья, максимум и минимум прошлого дня и прошлой недели.", "Liquidity. These are places where other traders’ stops sit: swing highs and lows, equal highs and lows, the previous day’s and week’s high and low.", "Likidite. Diğer yatırımcıların stoplarının durduğu yerler: swing high ve swing low, eşit tepeler ve dipler, önceki günün ve haftanın zirvesi ile dibi."],
    ["Сбор ликвидности (sweep). Цена тенью пробивает такой уровень и закрывается обратно. Для шорта — сбор сверху (buy-side), для лонга — снизу (sell-side). Ищем за последние # свечей.", "Liquidity sweep. Price pierces such a level with a wick and closes back. For a short — a sweep above (buy-side), for a long — below (sell-side). We look back # candles.", "Likidite alımı (sweep). Fiyat fitille seviyeyi deler ve geri kapanır. Short için yukarıda (buy-side), long için aşağıda (sell-side). Son # muma bakılır."],
    ["Слом структуры (MSS или BOS). После сбора, не позже чем через # свечей, цена должна пробить последний swing в нашу сторону. Импульс — когда тело свечи больше #.# ATR.", "Structure break (MSS or BOS). After the sweep, within # candles, price must break the last swing in our direction. Displacement — when a candle body is larger than #.# ATR.", "Yapı kırılımı (MSS veya BOS). Alımdan sonra en geç # mum içinde fiyat son swing’i bizim yönümüze kırmalı. İtki — mum gövdesi #.# ATR’den büyük olduğunda."],
    ["Зона входа FVG или IFVG. FVG — разрыв между свечами после слома (не меньше #.# ATR). IFVG — FVG, который цена пробила и он стал работать в другую сторону.", "Entry zone FVG or IFVG. FVG — a gap between candles after the break (at least #.# ATR). IFVG — an FVG that price broke through, so it now works the other way.", "Giriş bölgesi FVG veya IFVG. FVG — kırılımdan sonra mumlar arasındaki boşluk (en az #.# ATR). IFVG — fiyatın kırdığı ve artık ters yönde çalışan FVG."],
    ["Вход. Если цена уже в зоне — вход по рынку. Если нет — лимитный ордер на край зоны, ждём отката.", "Entry. If price is already in the zone — market entry. If not — a limit order at the zone edge, waiting for a pullback.", "Giriş. Fiyat zaten bölgedeyse — piyasadan giriş. Değilse — bölge kenarına limit emir, geri çekilme beklenir."],
    ["Проверка: если после зоны цена уже дошла до стопа или до цели — сетап отработал, бот его пропускает.", "Check: if after the zone price has already reached the stop or the target, the setup has played out and the bot skips it.", "Kontrol: bölgeden sonra fiyat stop’a veya hedefe zaten ulaştıysa kurulum sonuçlanmıştır, bot atlar."],
    ["Premium/discount и киллзоны (Лондон #:#–#:#, Нью-Йорк #:#–#:#, Нью-Йорк PM #:#–#:# по Ташкенту) бот показывает как подсказку, но сделку из-за них не запрещает.", "Premium/discount and kill zones (London #:#–#:#, New York #:#–#:#, New York PM #:#–#:# Tashkent time) are shown as hints, but the bot doesn’t block trades because of them.", "Premium/discount ve kill zone’lar (Londra #:#–#:#, New York #:#–#:#, New York PM #:#–#:# Taşkent saatiyle) ipucu olarak gösterilir, ama bot bunlar yüzünden işlemi engellemez."],
    ["Объём: два фильтра", "Volume: two filters", "Hacim: iki filtre"],
    ["DVWAP — средняя цена дня с учётом объёма (с #:# UTC, то есть с #:# по Ташкенту). Лонг только когда цена выше DVWAP, шорт — когда ниже. Первые # свечи дня бот ждёт: DVWAP ещё не сложился.", "DVWAP — the day’s volume-weighted average price (from #:# UTC, i.e. #:# Tashkent). Long only when price is above DVWAP, short — when below. The bot waits out the first # candles of the day: DVWAP isn’t formed yet.", "DVWAP — günün hacim ağırlıklı ortalama fiyatı (#:# UTC’den, yani Taşkent #:#’ten). Long sadece fiyat DVWAP üstündeyken, short — altındayken. Bot günün ilk # mumunu bekler: DVWAP henüz oluşmamıştır."],
    ["POC — цена, где прошёл самый большой объём. Бот считает два POC: за последние сутки и за текущий день. Шорт — только если вход на POC или выше (продаём дорого). Лонг — только если вход на POC или ниже (покупаем дёшево). Хватает одного из двух POC.", "POC — the price where the most volume traded. The bot uses two POCs: for the last day and for the current day. Short — only if entry is at or above POC (sell high). Long — only if entry is at or below POC (buy low). One of the two POCs is enough.", "POC — en çok hacmin işlendiği fiyat. Bot iki POC kullanır: son bir gün ve bugün. Short — sadece giriş POC’ta veya üstündeyse (pahalı sat). Long — sadece giriş POC’ta veya altındaysa (ucuz al). İki POC’tan biri yeterli."],
    ["Зачем: на истории золота #–# с этими фильтрами винрейт #% против #% без них, прибыль выше, а просадка вдвое меньше.", "Why: on gold history #–# with these filters the win rate is #% versus #% without them, profit is higher and drawdown is half as deep.", "Neden: #–# altın geçmişinde bu filtrelerle kazanma oranı %# iken filtresiz %#, kâr daha yüksek ve düşüş yarı yarıya."],
    ["Стоп, тейк, лот и лимиты", "Stop, take, lot and limits", "Stop, kâr al, lot ve limitler"],
    ["Стоп — за экстремумом сбора ликвидности плюс небольшой запас (#.# ATR). Если такой стоп шире # пипсов — сигнал пропускается.", "Stop — beyond the sweep extreme plus a small buffer (#.# ATR). If that stop is wider than # pips, the signal is skipped.", "Stop — likidite alımı ekstremumunun ötesinde artı küçük pay (#.# ATR). Bu stop # pip’ten genişse sinyal atlanır."],
    ["Тейк — ближайшая нетронутая ликвидность в сторону сделки, но не ближе #R (# размер стопа). Если такой нет — тейк #R.", "Take — the nearest untouched liquidity in the trade direction, but no closer than #R (# stop size). If there is none — take #R.", "Kâr al — işlem yönündeki en yakın dokunulmamış likidite, ama #R’den (# stop boyu) yakın değil. Yoksa — kâr al #R."],
    ["Лот #.#. Демо-счёт на сайте считается от # $ с # декабря: # пипс = #.# $, максимальный стоп #п = −# $.", "Lot #.#. The site demo account counts from # $ since December #: # pip = #.# $, max stop #p = −# $.", "Lot #.#. Sitedeki demo hesap # $’dan # Aralık’tan itibaren sayılır: # pip = #.# $, maks stop #p = −# $."],
    ["Лимиты для MT#: только демо-счёт, не больше # сделок в день, после −#% за день — до завтра без сделок, одна позиция за раз.", "Limits for MT#: demo account only, no more than # trades a day, after −#% in a day — no trades until tomorrow, one position at a time.", "MT# limitleri: sadece demo hesap, günde en fazla # işlem, günde −%# sonrası yarına kadar işlem yok, aynı anda tek pozisyon."],
    ["Откуда цены и как часто проверяет", "Where prices come from and how often it checks", "Fiyatlar nereden geliyor ve ne sıklıkla kontrol ediyor"],
    ["Цены — PAXG на Binance (токен, # PAXG = # унция золота). Цена почти как XAUUSD у брокера; расстояния до стопа и тейка бот передаёт в пипсах, поэтому разница цен не мешает.", "Prices — PAXG on Binance (a token, # PAXG = # oz of gold). The price is almost the same as the broker’s XAUUSD; the bot passes stop and take distances in pips, so the price difference doesn’t matter.", "Fiyatlar — Binance’taki PAXG (token, # PAXG = # ons altın). Fiyat aracı kurumdaki XAUUSD’ye çok yakın; bot stop ve kâr al mesafelerini pip olarak verir, bu yüzden fiyat farkı sorun olmaz."],
    ["Проверка — каждые # минут, пн–пт, по закрытым свечам 15m. Итог сохраняется, и сайт показывает его в карточке бота и в сигналах.", "Checks — every # minutes, Mon–Fri, on closed 15m candles. The result is saved and the site shows it on the bot card and in signals.", "Kontrol — her # dakikada, Pzt–Cum, kapanmış 15m mumlarda. Sonuç kaydedilir, site bunu bot kartında ve sinyallerde gösterir."],
    ["В MT# бот откроет сделку сам, только когда будет подключён MetaApi. Сейчас он даёт сигналы, а результат считается на демо-счёте сайта.", "The bot will open trades in MT# by itself only once MetaApi is connected. For now it gives signals and the result is counted on the site’s demo account.", "Bot MT#’te işlemi kendisi ancak MetaApi bağlanınca açacak. Şimdilik sinyal verir, sonuç sitenin demo hesabında sayılır."],
    ["Страница Volume (для ручного анализа)", "Volume page (for manual analysis)", "Volume sayfası (manuel analiz için)"],
    ["Это отдельный график объёма без ICT. Бот по нему не торгует — он нужен вам, чтобы смотреть поток ордеров.", "This is a separate volume chart without ICT. The bot doesn’t trade from it — it’s for you to watch the order flow.", "Bu ICT’siz ayrı bir hacim grafiği. Bot buna göre işlem yapmaz — emir akışını izlemeniz içindir."],
    ["Зона — зона стоимости дня: VAH, POC, VAL (#% объёма дня). Растёт ступеньками вживую, без подглядывания в будущее.", "Zone — the day’s value area: VAH, POC, VAL (#% of the day’s volume). Updates in steps live, without looking into the future.", "Bölge — günün değer alanı: VAH, POC, VAL (gün hacminin %#’i). Canlı olarak basamak basamak değişir, geleceğe bakmadan."],
    ["Профиль справа — объём дня по ценам: продажи слева, покупки справа.", "Profile on the right — the day’s volume by price: sells on the left, buys on the right.", "Sağdaki profil — günün fiyatlara göre hacmi: satışlar solda, alışlar sağda."],
    ["Пузыри — крупные рыночные сделки (верхние #.#%): голубые — покупки, розовые — продажи.", "Bubbles — large market trades (top #.#%): blue — buys, pink — sells.", "Baloncuklar — büyük piyasa işlemleri (en üst %#.#): mavi — alış, pembe — satış."],
    ["Поглощение — дельта свечи в #.# раза больше средней, а свеча закрылась против неё: крупный игрок «съел» агрессию лимитными заявками.", "Absorption — the candle delta is #.# times the average, but the candle closed against it: a big player absorbed the aggression with limit orders.", "Emilim — mum deltası ortalamanın #.# katı, ama mum ona karşı kapandı: büyük bir oyuncu agresyonu limit emirlerle “yuttu”."],
    ["Цифры (футпринт) — продажи и покупки на каждой цене внутри свечи. Есть за последние # часа и вживую. Сверено с Binance: совпадает до сделки.", "Numbers (footprint) — sells and buys at each price inside a candle. Available for the last # hours and live. Checked against Binance: matches trade for trade.", "Rakamlar (footprint) — mum içindeki her fiyatta satış ve alışlar. Son # saat ve canlı. Binance ile karşılaştırıldı: işlem işlem eşleşiyor."],
    ["Чего бот не знает", "What the bot doesn’t know", "Botun bilmedikleri"],
    ["Новости и календарь (NFP, ставка ФРС) бот не учитывает — перед сильными новостями лучше не входить.", "The bot ignores news and the calendar (NFP, Fed rate) — better not to enter before major news.", "Bot haberleri ve takvimi (NFP, Fed faizi) dikkate almaz — güçlü haberlerden önce girmemek daha iyi."],
    ["Объём PAXG намного меньше настоящего рынка золота, поэтому фильтры объёма — приближение, а не полный поток ордеров.", "PAXG volume is much smaller than the real gold market, so the volume filters are an approximation, not the full order flow.", "PAXG hacmi gerçek altın piyasasından çok daha küçük, bu yüzden hacim filtreleri tam emir akışı değil, yaklaşık bir göstergedir."],
    ["Это авто-анализ по правилам, не совет. Решение и риск — ваши.", "This is automated analysis by rules, not advice. The decision and risk are yours.", "Bu kurallara dayalı otomatik analizdir, tavsiye değildir. Karar ve risk sizindir."],
    // ── TradingView-страница ──
    ['Monvy · индикатор для TradingView', 'Monvy · indicator for TradingView', 'Monvy · TradingView göstergesi'], ['Индикатор Monvy для TradingView', 'Monvy indicator for TradingView', 'TradingView için Monvy göstergesi'],
    ['← Назад в Monvy', '← Back to Monvy', '← Monvy’ye dön'], ['Скопировать код', 'Copy code', 'Kodu kopyala'],
    ['Та же стратегия, что на сайте: тренд #H → сбор ликвидности → слом структуры → FVG → вход, фильтр DVWAP. Работает на настоящих котировках XAUUSD в вашем TradingView. Пароль никому давать не нужно.', 'The same strategy as on the site: #H trend → liquidity sweep → structure break → FVG → entry, DVWAP filter. Works on real XAUUSD quotes in your TradingView. You don’t need to give anyone your password.', 'Sitedeki stratejinin aynısı: #H trend → likidite alımı → yapı kırılımı → FVG → giriş, DVWAP filtresi. TradingView’inizdeki gerçek XAUUSD fiyatlarında çalışır. Şifrenizi kimseye vermeniz gerekmez.'],
    ['Шаг #. Один раз добавить индикатор', 'Step #. Add the indicator once', 'Adım #. Göstergeyi bir kez ekleyin'], ['Шаг #. Смотреть в приложении на iPhone', 'Step #. Watch it in the iPhone app', 'Adım #. iPhone uygulamasında izleyin'],
    ['Шаг #. Уведомления на телефон', 'Step #. Notifications on your phone', 'Adım #. Telefona bildirimler'],
    ['В приложении TradingView на iPhone нет редактора кода, поэтому один раз нужен сайт TradingView в полной версии (на компьютере или в Safari).', 'The TradingView iPhone app has no code editor, so you need the full TradingView website once (on a computer or in Safari).', 'iPhone’daki TradingView uygulamasında kod editörü yok, bu yüzden bir kez TradingView’in tam sürüm sitesi gerekir (bilgisayarda veya Safari’de).'],
    ['На iPhone: нажмите', 'On iPhone: tap', 'iPhone’da: dokunun'], ['слева в адресной строке →', 'on the left of the address bar →', 'adres çubuğunun solunda →'],
    ['Откройте в Safari', 'Open in Safari', 'Safari’de açın'], ['и войдите в свой аккаунт.', 'and sign in to your account.', 've hesabınıza giriş yapın.'],
    ['Внизу графика откройте вкладку', 'At the bottom of the chart open the tab', 'Grafiğin altında sekmeyi açın'],
    ['Выделите весь текст в редакторе и вставьте скопированный код вместо него.', 'Select all text in the editor and paste the copied code instead.', 'Editördeki tüm metni seçip yerine kopyalanan kodu yapıştırın.'],
    ['Нажмите', 'Tap', 'Dokunun'], ['(назовите Monvy), затем', '(name it Monvy), then', '(adını Monvy koyun), sonra'], ['и сохраните.', 'and save.', 've kaydedin.'],
    ['Откройте приложение TradingView, график', 'Open the TradingView app, chart', 'TradingView uygulamasını açın, grafik'],
    ['(OANDA или ваш брокер, если есть).', '(OANDA or your broker, if available).', '(OANDA veya varsa aracı kurumunuz).'],
    ['Настройки (шестерёнка у индикатора): стоп и тейк в пипсах, старший ТФ, фильтр DVWAP.', 'Settings (gear icon on the indicator): stop and take in pips, higher TF, DVWAP filter.', 'Ayarlar (göstergedeki dişli): pip cinsinden stop ve kâr al, üst ZD, DVWAP filtresi.'],
    ['На графике с индикатором нажмите', 'On the chart with the indicator tap', 'Göstergeli grafikte dokunun'], ['(будильник) →', '(alarm clock) →', '(çalar saat) →'],
    ['Условие:', 'Condition:', 'Koşul:'], ['Включите', 'Turn on', 'Açın'],
    ['Придёт: новый сигнал (вход, SL, TP), закрытие по тейку или по стопу.', 'You’ll get: a new signal (entry, SL, TP), close by take or by stop.', 'Gelecek: yeni sinyal (giriş, SL, TP), kâr al veya stop ile kapanış.'],
    ['зелёная/красная рамка — сделка (тейк/стоп), подпись с входом, SL и TP. Сигнал держится до SL или TP. Голубая линия — DVWAP. Таблица справа: тренд, текущий сигнал и итоги по истории этого графика (без спреда).', 'green/red box — the trade (take/stop), label with entry, SL and TP. The signal stays until SL or TP. Blue line — DVWAP. Table on the right: trend, current signal and results over this chart’s history (no spread).', 'yeşil/kırmızı kutu — işlem (kâr al/stop), giriş, SL ve TP etiketi. Sinyal SL veya TP’ye kadar kalır. Mavi çizgi — DVWAP. Sağdaki tablo: trend, güncel sinyal ve bu grafiğin geçmişindeki sonuçlar (spread hariç).'],
    ['Код выделен — нажмите «Скопировать» в меню', 'Code selected — tap “Copy” in the menu', 'Kod seçildi — menüde “Kopyala”ya dokunun'],
    ['Скопировано ✓ Теперь вставьте в Редактор Pine', 'Copied ✓ Now paste it into the Pine Editor', 'Kopyalandı ✓ Şimdi Pine Editörü’ne yapıştırın'],
    ['Не удалось загрузить код. Обновите страницу.', 'Couldn’t load the code. Refresh the page.', 'Kod yüklenemedi. Sayfayı yenileyin.'],
    ['Сохранить', 'Save', 'Kaydet'], ['Оповещения', 'Alerts', 'Alarmlar'], ['Мои скрипты', 'My scripts', 'Komut dosyalarım'], ['Редактор Pine', 'Pine Editor', 'Pine Editörü'],
    ['Добавить на график', 'Add to chart', 'Grafiğe ekle'], ['Уведомление в приложении', 'Notify in app', 'Uygulama içi bildirim'],
    ['Любой вызов функции alert()', 'Any alert() function call', 'Herhangi bir alert() fonksiyonu çağrısı'], ['Запросить настольный веб-сайт', 'Request Desktop Website', 'Masaüstü Web Sitesini İste'],
    ['Скопировать', 'Copy', 'Kopyala'], ['«аА»', '“aA”', '“aA”'],
  ];

  const CY = /[А-Яа-яЁё]/;
  // Число: 3654.79, 3 654,79 (русский формат с пробелами), 40
  const NUM = /\d{1,3}(?:[\u00a0\u202f ]\d{3})+(?:[.,]\d+)?|\d+(?:[.,]\d+)?/g;
  const L = LANGS.indexOf(lang);
  const norm = k => k.replace(/\s+/g, ' ').trim();
  const exact = new Map();
  // Числа в словаре тоже становятся # — подставляются из текста по порядку
  const H = x => x.replace(NUM, '#').replace(/#[.,]#/g, '#');
  for (const row of D) { const k = norm(H(row[0])); if (!exact.has(k)) exact.set(k, H(row[L] || row[1])); }
  // Кусочки: длинные первыми; # в ключе — любое число, переносится в перевод
  const LET = 'А-Яа-яЁё';
  let frags = null;
  function fragList() {
    if (frags) return frags;
    frags = [...exact].sort((x, y) => y[0].length - x[0].length).map(([k, v]) => {
      const body = k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s+').replace(/#/g, '(' + NUM.source + ')');
      const re = new RegExp((CY.test(k[0]) ? `(?<![${LET}])` : '') + body + (CY.test(k[k.length - 1]) ? `(?![${LET}])` : ''), 'g');
      return [re, v];
    });
    return frags;
  }
  const unit = lang === 'tr' ? { п: 'p', ч: 's', м: 'dk' } : { п: 'p', ч: 'h', м: 'm' };
  const cache = new Map();

  function trLine(line) {
    const m = line.match(/^(\s*[✓✗•·⚡🤖●←→\-–—]*\s*)([\s\S]*?)(\s*[.:;,!?]?\s*)$/u);
    const pre = m ? m[1] : '', core = m ? m[2] : line, post = m ? m[3] : '';
    if (!CY.test(core)) return line;
    const nums = core.match(NUM) || [];
    const key = norm(core.replace(NUM, '#'));
    const p0 = pre.trim(), q0 = post.trim();
    for (const [k, a, b] of [[key, pre, post], [key + q0, pre, ''], [p0 + ' ' + key, '', post], [p0 + ' ' + key + q0, '', ''], [p0 + key, '', post]]) {
      const hit = exact.get(norm(k));
      if (hit !== undefined) return a + fill(hit, nums) + b;
    }
    let out = core;
    for (const [re, v] of fragList()) {
      if (!CY.test(out)) break;
      re.lastIndex = 0;
      out = out.replace(re, (...g) => { let i = 1; return v.replace(/#/g, () => (typeof g[i] === 'string' && /\d/.test(g[i]) ? g[i++] : '#')); });
    }
    out = out.replace(/(\d)\s?([пчм])(?![А-Яа-яЁё])/g, (s, d, u) => d + unit[u]);
    return pre + out + post;
  }
  function fill(t, nums) { let i = 0; return t.replace(/#/g, () => (i < nums.length ? nums[i++] : '#')); }
  function T(s) {
    if (lang === 'ru' || s == null) return s;
    s = String(s);
    if (!CY.test(s)) return s;
    if (cache.has(s)) return cache.get(s);
    const r = s.split('\n').map(trLine).join('\n');
    if (cache.size > 5000) cache.clear();
    cache.set(s, r);
    return r;
  }

  window.MonvyLang = {
    lang, langs: LANGS, t: T,
    set(l) { if (!LANGS.includes(l) || l === lang) return; try { localStorage.setItem('monvy-lang', l); } catch (e) { /* ignore */ } location.reload(); },
  };
  if (lang === 'ru') return;

  document.documentElement.lang = lang;
  const SKIP = new Set(['SCRIPT', 'STYLE', 'PRE', 'CODE', 'TEXTAREA']);
  const ATTRS = ['title', 'placeholder', 'aria-label'];
  function trText(n) {
    const p = n.parentNode;
    if (!p || SKIP.has(p.nodeName) || (p.closest && p.closest('[data-noi18n]'))) return;
    const v = n.nodeValue;
    if (!CY.test(v)) return;
    const r = T(v);
    if (r !== v) n.nodeValue = r;
  }
  function trEl(el) {
    if (SKIP.has(el.nodeName)) return;
    for (const a of ATTRS) { const v = el.getAttribute && el.getAttribute(a); if (v && CY.test(v)) { const r = T(v); if (r !== v) el.setAttribute(a, r); } }
  }
  function walk(root) {
    if (root.nodeType === 3) return trText(root);
    if (root.nodeType !== 1 || SKIP.has(root.nodeName)) return;
    trEl(root);
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
      acceptNode: n => (n.nodeType === 1 && SKIP.has(n.nodeName) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
    });
    let n; while ((n = w.nextNode())) { if (n.nodeType === 3) trText(n); else trEl(n); }
  }
  const mo = new MutationObserver(list => {
    for (const m of list) {
      if (m.type === 'characterData') trText(m.target);
      else if (m.type === 'attributes') trEl(m.target);
      else m.addedNodes.forEach(walk);
    }
  });
  // Следим с самого начала: страница переводится, пока браузер её читает, без мигания русского
  mo.observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  function start() { walk(document.documentElement); if (document.title && CY.test(document.title)) document.title = T(document.title); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();

  // Надписи на canvas (свой график, Volume, Lightweight Charts) и системные окна
  const C = window.CanvasRenderingContext2D && CanvasRenderingContext2D.prototype;
  if (C) for (const f of ['fillText', 'strokeText', 'measureText']) {
    const o = C[f];
    C[f] = function (t, ...a) { return o.call(this, typeof t === 'string' && CY.test(t) ? T(t) : t, ...a); };
  }
  for (const f of ['alert', 'confirm', 'prompt']) {
    const o = window[f];
    if (o) window[f] = function (m, ...a) { return o.call(window, T(m), ...a); };
  }
})();
