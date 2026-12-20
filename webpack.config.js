const fs = require('fs');
const path = require('path');
const { ModuleFederationPlugin } = require('webpack').container;
const HtmlWebpackPlugin = require('html-webpack-plugin');

const isProd = process.env.NODE_ENV === 'production' || process.env.CI === 'true' || process.env.CI === '1';
const certPath = path.join(__dirname, 'ssl', 'certificate.pem');
const keyPath = path.join(__dirname, 'ssl', 'private-key.pem');
const hasSslCerts = fs.existsSync(certPath) && fs.existsSync(keyPath);

module.exports = {
  entry: ['./src/js/index.js', './src/main.ts'],
  mode: isProd ? 'production' : 'development',
  devtool: isProd ? 'source-map' : 'eval-cheap-module-source-map',

  output: {
    filename: 'bundle.js',
    chunkFilename: '[name].bundle.js',
    path: path.resolve(__dirname, 'dist'),
    clean: true,
    publicPath: isProd ? '/CityGenerator/' : '/',
  },

  resolve: {
    extensions: ['.ts', '.tsx', '.js', '.json'],
    alias: {
      '@cityManagers': path.resolve(__dirname, 'src/js/cityManagers'),
      'lodash$': path.resolve(__dirname, 'src/js/lodash.js'),
    },
  },

  module: {
    rules: [
      {
        test: /\.tsx?$/,
        use: {
          loader: 'ts-loader',
          options: {
            transpileOnly: true,
          },
        },
        exclude: /node_modules/,
      },
      {
        test: /\.json$/,
        type: 'json',
      },
      {
        test: /\.css$/i,
        use: ['style-loader', 'css-loader'],
      },
      {
        test: /\.(png|jpg|jpeg|gif|svg|woff2?|eot|ttf)$/,
        type: 'asset/resource',
      },
    ],
  },

  plugins: [
    new HtmlWebpackPlugin({
      title: 'CityGenerator',
      template: './src/html/index.html',
      filename: 'index.html',
      inject: 'body',
      minify: isProd
        ? {
            collapseWhitespace: true,
            removeComments: true,
            removeRedundantAttributes: true,
            useShortDoctype: true,
          }
        : false,
    }),
    new ModuleFederationPlugin({
      name: 'fabcity',
      filename: 'remoteEntry.js',
      exposes: {
        './Module': './src/main',
      },
      shared: {
        underscore: { singleton: true, requiredVersion: false },
        jszip: { singleton: true, eager: true, requiredVersion: false },
        convnetjs: { singleton: true, requiredVersion: false },
        'digibyte-js': { singleton: true, requiredVersion: false },
        browserify: { singleton: true, requiredVersion: false },
        flatbush: { singleton: true, requiredVersion: false },
        jdenticon: { singleton: true, eager: false, requiredVersion: false },
      },
    }),
  ],

  devServer: {
    static: {
      directory: path.join(__dirname, 'dist'),
    },
    server: hasSslCerts
      ? {
          type: 'https',
          options: {
            key: fs.readFileSync(keyPath),
            cert: fs.readFileSync(certPath),
          },
        }
      : 'http',
    port: 8002,
    open: true,
    hot: true,
    compress: true,
    historyApiFallback: {
      index: '/index.html',
    },
  },

  optimization: {
    splitChunks: {
      chunks: 'async',
    },
    moduleIds: 'deterministic',
    chunkIds: 'deterministic',
  },

  ignoreWarnings: [
    /Failed to parse source map/,
  ],
};

