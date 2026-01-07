FROM node:18-alpine

WORKDIR /app

# Itt feltételezzük, hogy van egy package.json-öd
# Ha még nincs kész a frontend, ez a rész hibaüzenetet adhat buildelésnél
COPY package*.json ./
RUN npm install

COPY . .

EXPOSE 3000
CMD ["npm", "start"]