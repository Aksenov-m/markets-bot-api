// Скрипт для анализа сохраненных span данных
const fs = require('fs');

try {
    // Читаем JSON файл
    const data = fs.readFileSync('spans-data.json', 'utf8');
    const jsonData = JSON.parse(data);
    
    console.log('=== АНАЛИЗ SPAN ДАННЫХ ===');
    console.log('URL:', jsonData.url);
    console.log('Время:', jsonData.timestamp);
    console.log('Всего элементов:', jsonData.totalSpans);
    
    // Группируем по типам
    const groupedByType = {};
    jsonData.spans.forEach(span => {
        if (!groupedByType[span.type]) {
            groupedByType[span.type] = [];
        }
        groupedByType[span.type].push(span);
    });
    
    console.log('\n=== ГРУППИРОВКА ПО ТИПАМ ===');
    Object.keys(groupedByType).forEach(type => {
        console.log(`${type}: ${groupedByType[type].length} элементов`);
    });
    
    // Показываем элементы с ценами
    console.log('\n=== ЭЛЕМЕНТЫ С ЦЕНАМИ ===');
    jsonData.spans.forEach((span, index) => {
        if (span.text && span.text.includes('₽')) {
            console.log(`${index + 1}. ${span.type}`);
            console.log(`   Классы: ${span.classes}`);
            console.log(`   Текст: ${span.text}`);
            console.log(`   HTML: ${span.html}`);
            console.log('---');
        }
    });
    
    // Показываем элементы с priceBlockWalletPrice
    console.log('\n=== ЭЛЕМЕНТЫ С priceBlockWalletPrice ===');
    jsonData.spans.forEach((span, index) => {
        if (span.classes && span.classes.includes('priceBlockWalletPrice')) {
            console.log(`${index + 1}. ${span.type}`);
            console.log(`   Классы: ${span.classes}`);
            console.log(`   Текст: ${span.text}`);
            console.log('---');
        }
    });
    
    // Показываем элементы с redPrice
    console.log('\n=== ЭЛЕМЕНТЫ С redPrice ===');
    jsonData.spans.forEach((span, index) => {
        if (span.classes && span.classes.includes('redPrice')) {
            console.log(`${index + 1}. ${span.type}`);
            console.log(`   Классы: ${span.classes}`);
            console.log(`   Текст: ${span.text}`);
            console.log('---');
        }
    });
    
} catch (error) {
    console.error('Ошибка при чтении файла:', error.message);
    console.log('Сначала запустите: npm start');
}

