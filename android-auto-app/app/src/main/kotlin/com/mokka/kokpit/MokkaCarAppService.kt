package com.mokka.kokpit

import androidx.car.app.CarAppService
import androidx.car.app.Session
import androidx.car.app.validation.HostValidator

class MokkaCarAppService : CarAppService() {

    override fun createHostValidator(): HostValidator {
        // Kişisel kullanım ve Android Auto "Bilinmeyen kaynaklar" testi için tüm hostlara izin verir
        return HostValidator.ALLOW_ALL_HOSTS_VALIDATOR
    }

    override fun onCreateSession(): Session {
        return MokkaCarSession()
    }
}
