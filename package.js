import fs from 'fs';
import path from 'path';

const outDir = path.join(process.cwd(), 'out', 'currency-converter');

// Функция рекурсивного копирования папки
function copyFolderSync(from, to) {
  if (!fs.existsSync(from)) return;
  fs.mkdirSync(to, { recursive: true });
  fs.readdirSync(from).forEach(element => {
    const stat = fs.lstatSync(path.join(from, element));
    if (stat.isFile()) {
      fs.copyFileSync(path.join(from, element), path.join(to, element));
    } else if (stat.isDirectory()) {
      copyFolderSync(path.join(from, element), path.join(to, element));
    }
  });
}

try {
  // Очистка предыдущей сборки
  if (fs.existsSync(outDir)) {
    fs.rmSync(outDir, { recursive: true, force: true });
  }
  fs.mkdirSync(outDir, { recursive: true });

  // Копирование необходимых файлов
  fs.copyFileSync('plugin.json', path.join(outDir, 'plugin.json'));
  fs.copyFileSync('main.py', path.join(outDir, 'main.py'));
  fs.copyFileSync('package.json', path.join(outDir, 'package.json'));
  
  copyFolderSync('dist', path.join(outDir, 'dist'));
  copyFolderSync('assets', path.join(outDir, 'assets'));

  console.log('\x1b[32m%s\x1b[0m', 'Плагин успешно упакован в папку: out/currency-converter');
  console.log('Скопируйте папку "currency-converter" целиком на Steam Deck в директорию: /home/deck/homebrew/plugins/');
} catch (error) {
  console.error('Ошибка упаковки плагина:', error);
  process.exit(1);
}
