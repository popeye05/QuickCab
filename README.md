# 🚀 Nurturing Innovation Project (1st Year College)

# QuickCab

> **Never overpay for rides again.** Compare prices from Uber, Ola, Rapido, and more - all in one place.

[![Made with Love](https://img.shields.io/badge/Made%20with-❤️-red.svg)](https://github.com/popeye05/QuickCab)
[![Team Vegapunks](https://img.shields.io/badge/Team-Vegapunks-yellow.svg)](https://github.com/popeye05)
[![MCKVIE](https://img.shields.io/badge/College-MCKVIE-green.svg)](https://mckvie.edu.in)

---

## 👥 Team Vegapunks

**Each member equally important. Together, we innovate.**

- **Project Director & Lead Developer**: [Swarnab Das](https://github.com/popeye05)
- **Project Management**: Pabitra Jana
- **Creative Direction**: Shiv Sankar Sarkar

*Engineering Students | MCKVIE, West Bengal, India*

---

## 🎯 What is QuickCab?

QuickCab is a ride comparison platform that helps users find the cheapest ride option across multiple providers. Instead of checking Uber, Ola, and Rapido separately, QuickCab does it all at once and shows you the best deal.

### ✨ Key Features

- 🔍 **Real-time Price Comparison** - Compare fares from multiple providers instantly
- 💰 **Smart Savings** - See exactly how much you save with each option
- 📍 **Location Search** - Powered by OpenStreetMap Nominatim (100% free)
- 🎨 **Beautiful UI** - Uber-inspired deep black theme with glassmorphism
- 🔐 **Secure Authentication** - JWT-based auth with Supabase
- ⚡ **Fast & Reliable** - Redis caching for lightning-fast responses
- 📱 **Deep Links** - Direct booking links to provider apps

---

## 🛠️ Tech Stack

### Frontend
- **React** with TypeScript
- **Tailwind CSS** for styling
- **React Router** for navigation
- **Axios** for API calls

### Backend
- **Node.js** with Express
- **TypeScript** for type safety
- **Supabase** (PostgreSQL) for database
- **Redis** for caching
- **JWT** for authentication

### Infrastructure
- **Docker** support
- **Winston** for logging
- **Jest** for testing

---

## 🚀 Getting Started

### Prerequisites

- Node.js (v18 or higher)
- PostgreSQL (via Supabase)
- Redis (optional, for caching)

### Installation

1. **Clone the repository**
   ```bash
   git clone https://github.com/popeye05/QuickCab.git
   cd QuickCab
   ```

2. **Install dependencies**
   ```bash
   # Backend
   npm install

   # Frontend
   cd frontend
   npm install
   cd ..
   ```

3. **Set up environment variables**
   ```bash
   cp .env.example .env
   ```
   
   Edit `.env` with your credentials:
   - Supabase URL and keys
   - Redis connection (optional)
   - JWT secret

4. **Set up the database**
   ```bash
   # Run the schema in Supabase SQL Editor
   # File: database/schema.sql
   ```

5. **Start the development servers**
   ```bash
   # Backend (runs on port 3000)
   npm run dev

   # Frontend (runs on port 3001)
   cd frontend
   npm start
   ```

6. **Open your browser**
   ```
   http://localhost:3001
   ```

---

## 📖 How It Works

### Current Implementation (Demo Mode)

QuickCab currently uses a **Realistic Pricing Engine** that calculates fares based on:
- Distance between pickup and destination (Haversine formula)
- Estimated travel time (based on city traffic)
- Provider-specific pricing models (Uber, Ola, Rapido)
- Dynamic surge pricing (peak hours, late night, weekends)

**Why Demo Mode?**
- Official APIs from Uber, Ola, and Rapido require partnerships
- Our pricing engine provides realistic estimates for demonstration
- Once QuickCab gains traction, we'll integrate official APIs

### Future Implementation

When we secure partnerships:
1. Real-time API integration with Uber, Ola, Rapido
2. Live pricing updates
3. Direct booking capabilities
4. Ride tracking

---

## 🎨 Design Philosophy

- **Uber Deep Black Theme** (#000000) - Professional and sleek
- **Color Palette**:
  - Red (#E1392A) - Primary actions
  - Yellow (#F7D117) - Highlights
  - Green (#2DB04B) - Success/Savings
- **Inter Font** - Clean and modern typography
- **Glassmorphism** - Subtle depth and elegance

---

## 📱 Features in Detail

### 1. Price Comparison
- Compare fares from multiple providers
- Sort by price, time, or rating
- See savings for each option

### 2. User Profiles
- Secure authentication
- Save favorite locations
- Set preferred providers
- View ride history (coming soon)

### 3. Settings
- Customize preferred providers
- Set maximum wait time
- Notification preferences

### 4. Location Search
- Powered by OpenStreetMap Nominatim
- Search for specific addresses
- "Use Current Location" feature
- Works for streets, landmarks, and cities

---

## 🔒 Security

- JWT-based authentication
- Password hashing with bcrypt
- Rate limiting on API endpoints
- CORS protection
- Input validation and sanitization

---

## 📊 Project Status

**Current Phase**: MVP/Demo
- ✅ Full-stack application built
- ✅ User authentication working
- ✅ Realistic pricing engine implemented
- ✅ Location search integrated
- ✅ Profile management functional
- ⏳ Awaiting official API partnerships

---

## 🤝 Contributing

This is a college project, but we welcome feedback and suggestions!

1. Fork the repository
2. Create your feature branch (`git checkout -b feature/AmazingFeature`)
3. Commit your changes (`git commit -m 'Add some AmazingFeature'`)
4. Push to the branch (`git push origin feature/AmazingFeature`)
5. Open a Pull Request

---

## 📄 License

This project is part of our college coursework and is intended for educational purposes.

---

## 📞 Contact

**Team Vegapunks**

- **Email**: Swarnab.popeye@outlook.com
- **GitHub**: [@popeye05](https://github.com/popeye05)
- **College**: MCKVIE, West Bengal, India

---

## 🙏 Acknowledgments

- **MCKVIE** for supporting innovation
- **OpenStreetMap** for free location services
- **Supabase** for database infrastructure
- **Our mentors** for guidance and support

---

## 💡 Future Roadmap

- [ ] Integrate official APIs (Uber, Ola, Rapido)
- [ ] Add ride tracking
- [ ] Implement payment gateway
- [ ] Mobile app (React Native)
- [ ] AI-powered price predictions
- [ ] Ride sharing features
- [ ] Multi-city support

---

<div align="center">

**Made with ❤️ by Team Vegapunks**

*Nurturing Innovation | 1st Year Engineering Project*

**MCKVIE, West Bengal, India**

[⭐ Star this repo](https://github.com/popeye05/QuickCab) if you find it helpful!

</div>
