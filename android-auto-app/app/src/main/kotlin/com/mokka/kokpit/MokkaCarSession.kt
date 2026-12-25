package com.mokka.kokpit

import android.content.Intent
import androidx.car.app.Screen
import androidx.car.app.Session

class MokkaCarSession : Session() {
    override fun onCreateScreen(intent: Intent): Screen {
        return MokkaMainScreen(carContext)
    }
}
