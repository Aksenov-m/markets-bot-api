// Исправленная версия с улучшенной диагностикой
const express = require('express');
const path = require('path');
const PORT = process.env.PORT || 3000
const wbRouter = require("./routes/wb")
const https = require('https')
const app = express()
const cheerio = require('cheerio');

// Проверяем режим разработки
const isDev = process.env.NODE_ENV === 'development' || process.argv.includes('--dev')
if (isDev) {
    console.log('🚀 Режим разработки включен - nodemon будет перезагружать при изменениях')
}

// Создаем случайные заголовки для обхода защиты
const userAgents = [
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/119.0.0.0 Safari/537.36',
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:109.0) Gecko/20100101 Firefox/121.0'
]

const options = {
    headers: {
        'User-Agent': userAgents[Math.floor(Math.random() * userAgents.length)],
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8',
        'Accept-Language': 'ru-RU,ru;q=0.9,en-US;q=0.8,en;q=0.7',
        'Accept-Encoding': 'gzip, deflate, br',
        'Cache-Control': 'max-age=0',
        'Sec-Ch-Ua': '"Not_A Brand";v="8", "Chromium";v="120", "Google Chrome";v="120"',
        'Sec-Ch-Ua-Mobile': '?0',
        'Sec-Ch-Ua-Platform': '"Windows"',
        'Sec-Fetch-Dest': 'document',
        'Sec-Fetch-Mode': 'navigate',
        'Sec-Fetch-Site': 'none',
        'Sec-Fetch-User': '?1',
        'Upgrade-Insecure-Requests': '1',
        'Referer': 'https://www.wildberries.ru/',
        'Connection': 'keep-alive',
        'DNT': '1'
    },
    timeout: 30000
}

// Middleware
app.use(express.json())
app.use("/", wbRouter)
const url = 'https://www.wildberries.ru/catalog/447991795/detail.aspx'

// Добавляем задержку перед запросом
setTimeout(() => {
    console.log('🔄 Начинаем запрос к Wildberries...')
    console.log('🌐 URL:', url)
    console.log('🤖 User-Agent:', options.headers['User-Agent'])
    
    https.get(url, options, (res) => {
        let data = ''
        
        res.on('data', (chunk) => {
            data += chunk
        })
        
        res.on('end', () => {
            try {
                const page = cheerio.load(data)
                
                // Диагностика загруженной страницы
                console.log('=== ДИАГНОСТИКА ===')
                console.log('Размер данных:', data.length)
                console.log('Заголовок страницы:', page('title').text())
                console.log('Есть ли body:', page('body').length > 0)
                
                // Показываем первые 500 символов HTML
                console.log('\n=== ПЕРВЫЕ 500 СИМВОЛОВ HTML ===')
                console.log(data.substring(0, 500))
                
                // Показываем последние 500 символов HTML
                console.log('\n=== ПОСЛЕДНИЕ 500 СИМВОЛОВ HTML ===')
                console.log(data.substring(data.length - 500))
                
                // Ищем ключевые слова в HTML
                console.log('\n=== ПОИСК КЛЮЧЕВЫХ СЛОВ ===')
                const keywords = ['wildberries', 'товар', 'цена', 'price', '₽', 'руб', 'JavaScript', 'script', 'div', 'span']
                keywords.forEach(keyword => {
                    const count = (data.toLowerCase().match(new RegExp(keyword, 'g')) || []).length
                    if (count > 0) {
                        console.log(`${keyword}: ${count} раз`)
                    }
                })
                
                // Проверяем, не заблокировали ли нас
                if (data.includes('Доступ ограничен') || data.includes('Access denied') || data.includes('403')) {
                    console.log('❌ Сайт заблокировал доступ')
                    return
                }
                
                // Проверяем, загрузилась ли страница товара
                if (data.includes('Товар не найден') || data.includes('404')) {
                    console.log('❌ Товар не найден')
                    return
                }
                
                // Проверяем, есть ли JavaScript, который может загружать контент
                if (data.includes('JavaScript') && data.includes('включен')) {
                    console.log('⚠️ Возможно, нужен JavaScript для загрузки контента')
                }
                
                // Считаем все элементы
                const allSpans = page('span')
                const allDivs = page('div')
                const allElements = page('*')
                
                console.log(`Всего span элементов: ${allSpans.length}`)
                console.log(`Всего div элементов: ${allDivs.length}`)
                console.log(`Всего элементов: ${allElements.length}`)
                
                // Ищем элементы с ценами
                const priceElements = page('*:contains("₽")')
                console.log(`Элементов с символом ₽: ${priceElements.length}`)
                
                // Собираем все span элементы в массив
                const spanData = []
                allSpans.each((i, el) => {
                    const $el = page(el)
                    spanData.push({
                        index: i,
                        tagName: $el.prop('tagName'),
                        classes: $el.attr('class') || 'нет классов',
                        text: $el.text().trim(),
                        html: $el.html()
                    })
                })
                
                // Сохраняем в JSON
                const fs = require('fs')
                const jsonData = {
                    url: url,
                    timestamp: new Date().toISOString(),
                    totalSpans: spanData.length,
                    totalDivs: allDivs.length,
                    totalElements: allElements.length,
                    priceElements: priceElements.length,
                    spans: spanData
                }
                
                fs.writeFileSync('spans-data.json', JSON.stringify(jsonData, null, 2))
                console.log(`Сохранено ${spanData.length} span элементов в spans-data.json`)
                
                // Сохраняем полный HTML для анализа
                fs.writeFileSync('full-page.html', data)
                console.log('Полная страница сохранена в full-page.html')
                
            } catch (error) {
                console.error('Ошибка при парсинге:', error.message)
            }
        })
        
        res.on('error', (error) => {
            console.error('Ошибка при загрузке:', error.message)
        })
    }).on('error', (error) => {
        console.error('Ошибка при запросе:', error.message)
    })
}, 2000) // Задержка 2 секунды

app.listen(PORT, () => {
    const timestamp = new Date().toLocaleString('ru-RU')
    console.log(`\n🚀 Сервер запущен на порту ${PORT}`)
    console.log(`⏰ Время запуска: ${timestamp}`)
    if (isDev) {
        console.log('🔄 Nodemon активен - изменения файлов будут перезагружать сервер')
        console.log('💡 Для ручной перезагрузки введите "rs" и нажмите Enter')
    }
    console.log('─'.repeat(50))
});


