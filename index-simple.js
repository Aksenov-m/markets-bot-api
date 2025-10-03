// Минимальная версия без cheerio
const express = require('express');
const path = require('path');
const https = require('https');

const PORT = process.env.PORT || 3000
const wbRouter = require("./routes/wb")
const app = express()

// Middleware
app.use(express.json())
app.use("/", wbRouter)

const url = 'https://www.wildberries.ru/catalog/447991795/detail.aspx'

app.listen(PORT, () => {
    console.log("Сервер слушает на порту 3000");
});

// Функция для парсинга цены без cheerio
function parsePrice() {
    const options = {
        headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
            'Accept-Language': 'ru-RU,ru;q=0.9',
            'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
            'Referer': 'https://www.wildberries.ru/'
        },
        timeout: 15000
    }
    
    https.get(url, options, (res) => {
        let data = ''
        
        res.on('data', (chunk) => {
            data += chunk
        })
        
        res.on('end', () => {
            try {
                // Поиск цены по регулярному выражению
                const priceRegex = /(\d+[\s\d]*\s*₽)/g
                const matches = data.match(priceRegex)
                
                if (matches && matches.length > 0) {
                    console.log('Найденные цены:')
                    matches.forEach((price, index) => {
                        console.log(`${index + 1}. ${price.trim()}`)
                    })
                } else {
                    console.log('Цены не найдены')
                }
                
                // Поиск по классам цены
                const classRegex = /class="[^"]*priceBlockWalletPrice[^"]*"[^>]*>([^<]+)</g
                let match
                console.log('\nПоиск по классам priceBlockWalletPrice:')
                while ((match = classRegex.exec(data)) !== null) {
                    console.log('Найдено:', match[1].trim())
                }
                
                // Поиск по классам redPrice
                const redPriceRegex = /class="[^"]*redPrice[^"]*"[^>]*>([^<]+)</g
                console.log('\nПоиск по классам redPrice:')
                while ((match = redPriceRegex.exec(data)) !== null) {
                    console.log('Найдено:', match[1].trim())
                }
                
            } catch (error) {
                console.error('Ошибка при парсинге:', error.message)
            }
        })
        
        res.on('error', (error) => {
            console.error('Ошибка при загрузке страницы:', error.message)
        })
    }).on('error', (error) => {
        console.error('Ошибка при запросе:', error.message)
    })
}

// Запускаем парсинг
parsePrice()

