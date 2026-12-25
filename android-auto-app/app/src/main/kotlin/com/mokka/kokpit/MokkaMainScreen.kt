package com.mokka.kokpit

import android.content.Intent
import android.net.Uri
import androidx.car.app.CarContext
import androidx.car.app.CarToast
import androidx.car.app.Screen
import androidx.car.app.model.Action
import androidx.car.app.model.ItemList
import androidx.car.app.model.ListTemplate
import androidx.car.app.model.Pane
import androidx.car.app.model.PaneTemplate
import androidx.car.app.model.Row
import androidx.car.app.model.Template

class MokkaMainScreen(carContext: CarContext) : Screen(carContext) {

    override fun onGetTemplate(): Template {
        val listBuilder = ItemList.Builder()
            .addItem(
                Row.Builder()
                    .setTitle("Opel Yetkili Servis")
                    .addText("En yakın servisi navigasyonda aç")
                    .setBrowsable(true)
                    .setOnClickListener { openMapSearch("Opel Yetkili Servis") }
                    .build()
            )
            .addItem(
                Row.Builder()
                    .setTitle("En Yakın Akaryakıt İstasyonu")
                    .addText("Haritada ara ve rota başlat")
                    .setBrowsable(true)
                    .setOnClickListener { openMapSearch("akaryakit istasyonu") }
                    .build()
            )
            .addItem(
                Row.Builder()
                    .setTitle("En Yakın Şarj İstasyonu")
                    .addText("Mokka Elektrik için şarj noktaları")
                    .setBrowsable(true)
                    .setOnClickListener { openMapSearch("elektrikli arac sarj istasyonu") }
                    .build()
            )
            .addItem(
                Row.Builder()
                    .setTitle("Opel Yol Yardım (444 67 35)")
                    .addText("7/24 asistans hattını ara")
                    .setOnClickListener { dialPhone("4446735") }
                    .build()
            )
            .addItem(
                Row.Builder()
                    .setTitle("Acil Çağrı (112)")
                    .addText("Tek numara acil yardım")
                    .setOnClickListener { dialPhone("112") }
                    .build()
            )
            .addItem(
                Row.Builder()
                    .setTitle("2024 Mokka Referans Bilgileri")
                    .addText("Lastik basıncı ve bakım aralığı")
                    .setBrowsable(true)
                    .setOnClickListener {
                        screenManager.push(MokkaInfoScreen(carContext))
                    }
                    .build()
            )

        return ListTemplate.Builder()
            .setSingleList(listBuilder.build())
            .setTitle("Mokka Kokpit")
            .setHeaderAction(Action.APP_ICON)
            .build()
    }

    private fun openMapSearch(query: String) {
        try {
            val intent = Intent(Intent.ACTION_VIEW, Uri.parse("geo:0,0?q=${Uri.encode(query)}"))
            carContext.startCarApp(intent)
        } catch (_: Exception) {
            CarToast.makeText(carContext, "Navigasyon uygulaması başlatılamadı.", CarToast.LENGTH_SHORT).show()
        }
    }

    private fun dialPhone(number: String) {
        try {
            val intent = Intent(Intent.ACTION_DIAL, Uri.parse("tel:$number"))
            carContext.startCarApp(intent)
        } catch (_: Exception) {
            CarToast.makeText(carContext, "Arama başlatılamadı.", CarToast.LENGTH_SHORT).show()
        }
    }
}

class MokkaInfoScreen(carContext: CarContext) : Screen(carContext) {

    override fun onGetTemplate(): Template {
        val pane = Pane.Builder()
            .addRow(
                Row.Builder()
                    .setTitle("Lastik Basınç Referansı (Soğuk)")
                    .addText("Ön: 2.4 bar · Arka: 2.2 bar (kapı içi etiketten doğrulayın)")
                    .build()
            )
            .addRow(
                Row.Builder()
                    .setTitle("Periyodik Bakım Aralığı")
                    .addText("Her 15.000 km veya 12 ayda bir")
                    .build()
            )
            .addRow(
                Row.Builder()
                    .setTitle("Tam Kokpit Ekranı")
                    .addText("GPS hız göstergesi ve tüketim günlüğü telefonda hazır")
                    .build()
            )
            .addAction(
                Action.Builder()
                    .setTitle("Yol Yardım Ara")
                    .setOnClickListener {
                        try {
                            carContext.startCarApp(Intent(Intent.ACTION_DIAL, Uri.parse("tel:4446735")))
                        } catch (_: Exception) {
                            CarToast.makeText(carContext, "Arama başlatılamadı.", CarToast.LENGTH_SHORT).show()
                        }
                    }
                    .build()
            )
            .build()

        return PaneTemplate.Builder(pane)
            .setTitle("2024 Opel Mokka")
            .setHeaderAction(Action.BACK)
            .build()
    }
}
