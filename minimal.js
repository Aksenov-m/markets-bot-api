// Максимально простая версия - только встроенные модули
const https = require('https');

console.log('Запуск минимальной версии...');

const url = 'https://www.wildberries.ru/catalog/447991795/detail.aspx';

const options = {
    headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
    }
};

https.get(url, options, (res) => {
    console.log('Статус:', res.statusCode);
    console.log('Заголовки:', res.headers);
    
    let data = '';
    
    res.on('data', (chunk) => {
        data += chunk;
    });
    
    res.on('end', () => {
        console.log('Данные получены, размер:', data.length);
        
        // Простой поиск цены
        const priceMatch = data.match(/(\d+[\s\d]*\s*₽)/);
        if (priceMatch) {
            console.log('Найдена цена:', priceMatch[1]);
        } else {
            console.log('Цена не найдена');
        }
        
        // Поиск по классу
        const classMatch = data.match(/class="[^"]*priceBlockWalletPrice[^"]*"[^>]*>([^<]+)</);
        if (classMatch) {
            console.log('Найдено по классу:', classMatch[1]);
        }
        
        console.log('Готово!');
    });
    
    res.on('error', (err) => {
        console.error('Ошибка ответа:', err);
    });
    
}).on('error', (err) => {
    console.error('Ошибка запроса:', err);
});

