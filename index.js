const dotenv = require('dotenv');
dotenv.config();
const express = require('express');
const path = require('path');
const PORT = process.env.PORT || 3000
const wbRouter = require("./routes/wb")
const https = require('https')
const app = express()
const { MongoClient } = require("mongodb");

app.use(express.json());
const client = new MongoClient(process.env.MONGODB_URI || "mongodb://localhost:27017");
const db = client.db(process.env.MONGODB_DB || "wbdb");
const users = db.collection("cards");
// Ensure explicit handles for used collections
const cardsWb = db.collection("cards");
const prices = db.collection("prices");
const priceEvents = db.collection("price_events");

// Track previous seen prices per product id (in-memory)
const previousPrices = new Map();

// Persist and compare last price across restarts
async function persistAndComparePrice(productId, currentPrice, context) {
  if (typeof currentPrice !== 'number') return null;
  try {
    const prevDoc = await prices.findOne({ id: productId });
    if (prevDoc && typeof prevDoc.lastPrice === 'number' && currentPrice < prevDoc.lastPrice) {
      const diff = prevDoc.lastPrice - currentPrice;
      const pct = Number(((diff / prevDoc.lastPrice) * 100).toFixed(2));
      console.log(`[DROP:DB] Цена снизилась: prev=${prevDoc.lastPrice}, current=${currentPrice}, -${diff} (-${pct}%), id=${productId}`);
      // Record event
      await priceEvents.insertOne({
        id: productId,
        prev: prevDoc.lastPrice,
        current: currentPrice,
        diff,
        pct,
        source: 'db',
        query: context && context.query,
        ts: new Date()
      });
    }
    await prices.updateOne(
      { id: productId },
      { $set: { id: productId, lastPrice: currentPrice, updatedAt: new Date() } },
      { upsert: true }
    );
    return prevDoc ? prevDoc.lastPrice : null;
  } catch (e) {
    console.log(`[WARN] persistAndComparePrice failed for id=${productId}: ${e && e.message}`);
    return null;
  }
}

const searchQuery = process.argv[2] || '135527550'

const queryParams = new URLSearchParams({
    ab_pers_testid: 'no_promo',
    ab_rec_testid: 'no_promo',
    ab_rel_testid: 'no_promo',
    ab_vis_testid: 'no_promo',
    appType: '1',
    curr: 'rub',
    dest: '-1257786',
    lang: 'ru',
    page: '1',
    query: `похожие ${searchQuery}`,
    resultset: 'catalog',
    spp: '30',
    suppressSpellcheck: 'false'
  });

const options = {
    hostname: 'u-recom.wb.ru',
    path: `/recom/ru/common/v8/search?${queryParams.toString()}`,
    // headers: {
    //   'accept': '*/*',
    //   'accept-language': 'ru-RU,ru;q=0.9,en-US;q=0.8,en;q=0.7',
    //   'clicks': '145726284=1759094804;447991795=1759002916;255026167=1758979799;371401057=1757447509;465096636=1757442790;236250193=1757356099;149686576=1757356075',
    //   'origin': 'https://www.wildberries.ru',
    //   'priority': 'u=1, i',
    //   'referer': 'https://www.wildberries.ru/catalog/145726284/detail.aspx?targetUrl=SP',
    //   'sec-ch-ua': '"Chromium";v="140", "Not=A?Brand";v="24", "Google Chrome";v="140"',
    //   'sec-ch-ua-mobile': '?1',
    //   'sec-ch-ua-platform': '"Android"',
    //   'sec-fetch-dest': 'empty',
    //   'sec-fetch-mode': 'cors',
    //   'sec-fetch-site': 'cross-site',
    //   'user-agent': 'Mozilla/5.0 (Linux; Android 6.0; Nexus 5 Build/MRA58N) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36',
    //   'x-userid': '0'
    // }
  };
  
  function runOnce() {
  const req = https.get(options, function (res) {
    const chunks = [];

    res.on('data', function (chunk) {
      chunks.push(chunk);
    });

    res.on('end', function () {
      const body = Buffer.concat(chunks);
      const text = body.toString();
      try {
        const json = JSON.parse(text);
        const products = (json && json.data && Array.isArray(json.data.products))
          ? json.data.products
          : (Array.isArray(json.products) ? json.products : []);

        if (products && products.length > 0) {
          const numericIdString = String(searchQuery).replace(/\D+/g, '');
          const targetId = numericIdString ? Number(numericIdString) : null;

          const found = products.find(p => {
            const pid = (typeof p.id !== 'undefined') ? Number(p.id) : null;
            const pnm = (typeof p.nmId !== 'undefined') ? Number(p.nmId) : null;
            return targetId !== null && (pid === targetId || pnm === targetId);
          });

          if (found) {
            const id = found.id || found.nmId || found.sku || targetId;
            const name = found.name || found.title || null;
            const brand = found.brand || null;
            // Calculate sale and base prices separately
            let priceSaleRub = null;
            let priceBaseRub = null;
            // WB product price from sizes[0].price.product (guarded)
            let priceWbRub = null;
            if (found && found.sizes && found.sizes[0] && found.sizes[0].price && typeof found.sizes[0].price.product === 'number') {
              priceWbRub = Math.round(found.sizes[0].price.product / 100);
            }
            if (typeof found.salePriceU === 'number') {
              priceSaleRub = Math.round(found.salePriceU / 100);
            } else if (typeof found.salePrice === 'number') {
              priceSaleRub = found.salePrice;
            }
            if (typeof found.priceU === 'number') {
              priceBaseRub = Math.round(found.priceU / 100);
            } else if (typeof found.price === 'number') {
              priceBaseRub = found.price;
            }
            if ((priceSaleRub === null || priceBaseRub === null) && found.sizes && found.sizes[0] && found.sizes[0].price) {
              const pr = found.sizes[0].price;
              if (priceSaleRub === null && typeof pr.total === 'number') {
                priceSaleRub = Math.round(pr.total / 100);
              }
              if (priceBaseRub === null && typeof pr.basic === 'number') {
                priceBaseRub = Math.round(pr.basic / 100);
              }
            }
            // If sale price is missing, fallback to base for priceSale to avoid nulls
            if (priceSaleRub === null && typeof priceBaseRub === 'number') {
              priceSaleRub = priceBaseRub;
            }
            // Backward-compatible overall price: prefer sale, then base
            const priceRub = (typeof priceSaleRub === 'number') ? priceSaleRub : (typeof priceBaseRub === 'number' ? priceBaseRub : null);
            const rating = (typeof found.rating !== 'undefined') ? found.rating : null;
            const feedbacks = (typeof found.feedbacks !== 'undefined') ? found.feedbacks : null;

            let url = null;
            let images = [];
            if (id) {
              url = `https://www.wildberries.ru/catalog/${id}/detail.aspx`;
              const part = Math.floor(Number(id) / 1000) * 1000;
              for (let i = 1; i <= Math.min(3, (found.pics || 3)); i++) {
                images.push(`https://images.wbstatic.net/big/new/${part}/${id}-${i}.jpg`);
              }
            }

            const percent = Number(process.env.WB_PERCENT || 6) / 100;
            const walletPrice = (typeof priceWbRub === 'number') ? (priceWbRub - Math.ceil(priceWbRub * percent)) : null;

            // Compare with previous seen price for this id (in-memory)
            const prev = previousPrices.get(id);
            if (typeof prev === 'number' && typeof priceRub === 'number' && priceRub < prev) {
              const diff = prev - priceRub;
              const pct = Number(((diff / prev) * 100).toFixed(2));
              console.log(`[DROP] Цена снизилась: prev=${prev}, current=${priceRub}, -${diff} (-${pct}%), id=${id}`);
              // store event
              (async () => {
                try {
                  await priceEvents.insertOne({ id, prev, current: priceRub, diff, pct, source: 'memory', query: searchQuery, ts: new Date() });
                } catch (e) {
                  console.log(`[WARN] failed to write price_event(memory) id=${id}: ${e && e.message}`);
                }
              })();
            }
            if (typeof priceRub === 'number') {
              previousPrices.set(id, priceRub);
            }

            // Persist and compare against DB-stored last price
            (async () => { await persistAndComparePrice(id, priceRub, { query: searchQuery }); })();

            const resultDoc = { query: searchQuery, item: { id, name, brand, price: priceRub, priceSale: priceSaleRub, priceBase: priceBaseRub, priceWb: priceWbRub, walletPrice, rating, feedbacks, url, images } };
            if (typeof priceRub === 'number' && typeof walletPrice === 'number' && priceRub < walletPrice) {
              console.log(`[ALERT] Цена ниже walletPrice: current=${priceRub}, wallet=${walletPrice}, id=${id}`);
            }
            cardsWb.insertOne(resultDoc);
            console.log(JSON.stringify(resultDoc, null, 2));
          } else {
            // Резервный запрос к карточному API WB по nm (id)
            const targetId = numericIdString ? Number(numericIdString) : null;
            if (targetId !== null) {
              const cardPath = `/cards/v2/detail?dest=-1257786&nm=${targetId}`;
              const cardReq = https.get({ hostname: 'card.wb.ru', path: cardPath }, function (cardRes) {
                const cardChunks = [];
                cardRes.on('data', function (c) { cardChunks.push(c); });
                cardRes.on('end', function () {
                  try {
                    const cardText = Buffer.concat(cardChunks).toString();
                    const cardJson = JSON.parse(cardText);
                    const cardProducts = cardJson && cardJson.data && Array.isArray(cardJson.data.products) ? cardJson.data.products : [];
                    const first = cardProducts[0];
                    if (first) {
                      const id = first.id || first.nmId || targetId;
                      const name = first.name || first.title || null;
                      const brand = first.brand || null;
                      // Calculate sale and base prices separately
                      let priceSaleRub = null;
                      let priceBaseRub = null;
                      // WB product price from sizes[0].price.product (guarded)
                      let priceWbRub = null;
                      if (first && first.sizes && first.sizes[0] && first.sizes[0].price && typeof first.sizes[0].price.product === 'number') {
                        priceWbRub = Math.round(first.sizes[0].price.product / 100);
                      }
                      if (typeof first.salePriceU === 'number') {
                        priceSaleRub = Math.round(first.salePriceU / 100);
                      } else if (typeof first.salePrice === 'number') {
                        priceSaleRub = first.salePrice;
                      }
                      if (typeof first.priceU === 'number') {
                        priceBaseRub = Math.round(first.priceU / 100);
                      } else if (typeof first.price === 'number') {
                        priceBaseRub = first.price;
                      }
                      if ((priceSaleRub === null || priceBaseRub === null) && first.sizes && first.sizes[0] && first.sizes[0].price) {
                        const pr = first.sizes[0].price;
                        if (priceSaleRub === null && typeof pr.total === 'number') {
                          priceSaleRub = Math.round(pr.total / 100);
                        }
                        if (priceBaseRub === null && typeof pr.basic === 'number') {
                          priceBaseRub = Math.round(pr.basic / 100);
                        }
                      }
                      // If sale price is missing, fallback to base for priceSale to avoid nulls
                      if (priceSaleRub === null && typeof priceBaseRub === 'number') {
                        priceSaleRub = priceBaseRub;
                      }
                      // Backward-compatible overall price: prefer sale, then base
                      const priceRub = (typeof priceSaleRub === 'number') ? priceSaleRub : (typeof priceBaseRub === 'number' ? priceBaseRub : null);
                      const rating = (typeof first.rating !== 'undefined') ? first.rating : null;
                      const feedbacks = (typeof first.feedbacks !== 'undefined') ? first.feedbacks : null;

                      let url = null;
                      let images = [];
                      if (id) {
                        url = `https://www.wildberries.ru/catalog/${id}/detail.aspx`;
                        const part = Math.floor(Number(id) / 1000) * 1000;
                        for (let i = 1; i <= Math.min(3, (first.pics || 3)); i++) {
                          images.push(`https://images.wbstatic.net/big/new/${part}/${id}-${i}.jpg`);
                        }
                      }

                      const percent = Number(process.env.WB_PERCENT || 6) / 100;
                      const walletPrice = (typeof priceWbRub === 'number') ? (priceWbRub - Math.ceil(priceWbRub * percent)) : null;

                      // Compare with previous seen price for this id (in-memory)
                      const prev = previousPrices.get(id);
                      if (typeof prev === 'number' && typeof priceRub === 'number' && priceRub < prev) {
                        const diff = prev - priceRub;
                        const pct = Number(((diff / prev) * 100).toFixed(2));
                        console.log(`[DROP] Цена снизилась: prev=${prev}, current=${priceRub}, -${diff} (-${pct}%), id=${id}`);
                        // store event
                        (async () => {
                          try {
                            await priceEvents.insertOne({ id, prev, current: priceRub, diff, pct, source: 'memory', query: searchQuery, ts: new Date() });
                          } catch (e) {
                            console.log(`[WARN] failed to write price_event(memory) id=${id}: ${e && e.message}`);
                          }
                        })();
                      }
                      if (typeof priceRub === 'number') {
                        previousPrices.set(id, priceRub);
                      }

                      // Persist and compare against DB-stored last price
                      (async () => { await persistAndComparePrice(id, priceRub, { query: searchQuery }); })();

                      if (typeof priceRub === 'number' && typeof walletPrice === 'number' && priceRub < walletPrice) {
                        console.log(`[ALERT] Цена ниже walletPrice: current=${priceRub}, wallet=${walletPrice}, id=${id}`);
                      }
                      console.log(JSON.stringify({ query: searchQuery, item: { id, name, brand, price: priceRub, priceSale: priceSaleRub, priceBase: priceBaseRub, priceWb: priceWbRub, walletPrice, rating, feedbacks, url, images } }, null, 2));
                    } else {
                      console.log(JSON.stringify({ query: searchQuery, error: 'Карточка по id не найдена в card API', available: products.length }, null, 2));
                    }
                  } catch (e2) {
                    console.log(JSON.stringify({ query: searchQuery, error: 'Ошибка парсинга ответа card API', details: String(e2 && e2.message) }, null, 2));
                  }
                });
              });
              cardReq.on('error', function (err) {
                console.log(JSON.stringify({ query: searchQuery, error: 'Ошибка запроса к card API', details: String(err && err.message) }, null, 2));
              });
            } else {
              console.log(JSON.stringify({ query: searchQuery, error: 'Не удалось извлечь числовой id из searchQuery', available: products.length }, null, 2));
            }
          }
        } else {
          console.log(text);
        }
      } catch (e) {
        console.log(text);
      }
    });
  });
  }
  runOnce();
  const POLL_MS = Number(process.env.POLL_MS || 60000);
  setInterval(runOnce, POLL_MS);

app.listen(PORT, () => {
 console.log("Сервер слушает на порту 3000");
});

// Функция для парсинга цены
// function parsePrice() {
//     const options = {
//         headers: {
//             'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
//             'Accept-Language': 'ru-RU,ru;q=0.9',
//             'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
//             'Referer': 'https://www.wildberries.ru/'
//         },
//         timeout: 15000
//     }
//     
//     https.get(url, options, (res) => {
//         let data = ''
//        
//         res.on('data', (chunk) => {
//             data += chunk
//         })
//        
//         res.on('end', () => {
//             try {
//                 const $ = cheerio.load(data)
//                
//                 // Ищем элемент с динамическими классами цены
//                 // Используем селекторы по частичному совпадению классов
//                 let priceElement = $('span[class*="priceBlockWalletPrice"][class*="redPrice"]')
//                
//                 // Если не найден, пробуем другие варианты
//                 if (priceElement.length === 0) {
//                     priceElement = $('span[class*="priceBlockWalletPrice"]')
//                 }
//                
//                 if (priceElement.length === 0) {
//                     priceElement = $('span[class*="redPrice"]')
//                 }
//                
//                 if (priceElement.length === 0) {
//                     // Ищем по другим возможным классам цены
//                     priceElement = $('span[class*="priceBlock"]')
//                 }
//                
//                 if (priceElement.length === 0) {
//                     // Ищем по тексту, содержащему символ валюты
//                     priceElement = $('span:contains("₽")')
//                 }
//                
//                 if (priceElement.length === 0) {
//                     // Ищем по тексту, содержащему цифры и пробелы (формат цены)
//                     priceElement = $('span').filter((i, el) => {
//                         const text = $(el).text().trim()
//                         return /^\d+[\s\d]*\s*₽$/.test(text)
//                     })
//                 }
//                
//                 if (priceElement.length > 0) {
//                     // Получаем textContent (аналог outerText)
//                     const price = priceElement.text().trim()
//                     console.log('Цена:', price)
//                     
//                     // Выводим найденные классы для отладки
//                     console.log('Найденные классы:', priceElement.attr('class'))
//                     
//                     // Также можно получить innerHTML
//                     const priceHTML = priceElement.html()
//                     console.log('HTML:', priceHTML)
//                 } else {
//                     console.log('Элемент с ценой не найден')
//                     
//                     // Выводим все span элементы с классами для отладки
//                     console.log('Все span элементы с классами:')
//                     $('span[class]').each((i, el) => {
//                         const classes = $(el).attr('class')
//                         const text = $(el).text().trim()
//                         if (text && classes && (classes.includes('price') || classes.includes('Price'))) {
//                             console.log(`- Классы: ${classes}, Текст: ${text}`)
//                         }
//                     })
//                 }
//             } catch (error) {
//                 console.error('Ошибка при парсинге:', error.message)
//             }
//         })
//        
//         res.on('error', (error) => {
//             console.error('Ошибка при загрузке страницы:', error.message)
//         })
//     }).on('error', (error) => {
//         console.error('Ошибка при запросе:', error.message)
//     })
// }

// // Запускаем парсинг
// parsePrice()
