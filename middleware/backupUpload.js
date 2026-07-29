const multer = require('multer');
const os = require('os');
const path = require('path');

const uploadBackup = multer({
  dest: os.tmpdir(),

  limits: {
    fileSize: 500 * 1024 * 1024
  },

  fileFilter: (req, file, cb) => {
    const extensao = path
      .extname(file.originalname)
      .toLowerCase();

    if (extensao !== '.certbackup') {
      return cb(
        new Error(
          'Selecione um arquivo .certbackup válido.'
        )
      );
    }

    cb(null, true);
  }
});

function receberArquivoBackup(
  req,
  res,
  next
) {
  uploadBackup.single('backup')(
    req,
    res,
    erro => {
      if (!erro) {
        return next();
      }

      if (
        erro instanceof multer.MulterError &&
        erro.code === 'LIMIT_FILE_SIZE'
      ) {
        return res.status(413).json({
          erro:
            'O arquivo de backup excede o limite permitido de 500 MB.'
        });
      }

      if (
        erro.message ===
        'Selecione um arquivo .certbackup válido.'
      ) {
        return res.status(400).json({
          erro: erro.message
        });
      }

      console.error(
        'Erro no upload do backup:',
        erro
      );

      return res.status(400).json({
        erro:
          'Não foi possível receber o arquivo de backup.'
      });
    }
  );
}

module.exports = {
  receberArquivoBackup
};

